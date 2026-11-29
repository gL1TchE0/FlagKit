// FlagKit helpers for .NET: Flagsmith local evaluation + webhook -> SSE.
//
// The .NET SDK has no public "refresh the environment now" call, which the
// webhook needs. So FlagKit fetches the environment document itself with the
// server-side key (the same request the SDK's poller makes) and hands it to
// the SDK through its public offline handler. Flag evaluation is still done
// in-process by the official SDK engine.
using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Channels;
using Flagsmith;
using OfflineHandler;

public static class Cfg
{
    // process env first, then the project/shared env file (re-read every call)
    public static string Get(string key, string fallback = "")
    {
        var fromEnv = Environment.GetEnvironmentVariable(key);
        if (!string.IsNullOrEmpty(fromEnv)) return fromEnv;
        foreach (var path in new[] { Environment.GetEnvironmentVariable("FLAGKIT_ENV_FILE"), ".env", "../.env" })
        {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) continue;
            foreach (var line in File.ReadLines(path))
            {
                var i = line.IndexOf('=');
                if (i > 0 && line[..i].Trim() == key) return line[(i + 1)..].Trim().Trim('"', '\'');
            }
        }
        return fallback;
    }
}

public sealed class FlagService
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
    private readonly object _lock = new();
    private FlagsmithClient? _client;
    private string? _key;
    private string? _docPath;
    private DateTime? _loadedAt;
    private readonly ConcurrentDictionary<Channel<string>, bool> _subscribers = new();

    public JsonObject Schema { get; } = LoadSchema();
    public bool Connected { get; private set; }
    public string? CacheLoadedAt => _loadedAt?.ToString("o");

    private static JsonObject LoadSchema()
    {
        foreach (var path in new[] { Environment.GetEnvironmentVariable("FLAGKIT_SCHEMA_PATH"), "flags.schema.json", "../flags.schema.json" })
            if (!string.IsNullOrEmpty(path) && File.Exists(path))
                return JsonNode.Parse(File.ReadAllText(path))!.AsObject();
        Console.WriteLine("[flagkit] flags.schema.json not found: no offline defaults");
        return new JsonObject();
    }

    // Watches the env file: picks up (or switches) the server key, refreshes
    // periodically, and retries quickly while Flagsmith is down.
    public void Start() => Task.Run(async () =>
    {
        for (var tick = 0; ; tick++)
        {
            var key = Cfg.Get("FLAGSMITH_SERVER_KEY");
            if (key != "" && key != _key)
            {
                Console.WriteLine($"[flagkit] Local evaluation client -> {Cfg.Get("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/")}");
                _key = key;
                lock (_lock) { _client = null; _loadedAt = null; }
                await Refresh();
            }
            else if (_key != null && (!Connected || tick % 10 == 0)) await Refresh();
            await Task.Delay(TimeSpan.FromSeconds(3));
        }
    });

    // Fetches the environment document now (start-up, periodic, and on every webhook).
    public async Task<bool> Refresh()
    {
        if (_key == null) return false;
        var ok = false;
        try
        {
            var apiUrl = Cfg.Get("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/").TrimEnd('/') + "/";
            using var request = new HttpRequestMessage(HttpMethod.Get, apiUrl + "environment-document/");
            request.Headers.Add("X-Environment-Key", _key);
            using var response = await _http.SendAsync(request);
            if (response.IsSuccessStatusCode)
            {
                var path = Path.Combine(Path.GetTempPath(), $"flagkit-env-{Guid.NewGuid():N}.json");
                await File.WriteAllTextAsync(path, await response.Content.ReadAsStringAsync());
                var client = new FlagsmithClient(new FlagsmithConfiguration
                {
                    OfflineMode = true,
                    OfflineHandler = new LocalFileHandler(path, new FileManager()),
                });
                string? oldPath;
                lock (_lock) { _client = client; oldPath = _docPath; _docPath = path; _loadedAt = DateTime.UtcNow; }
                if (oldPath != null) File.Delete(oldPath);
                ok = true;
            }
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException)
        {
            // Flagsmith unreachable: keep serving the last cached environment.
        }
        if (ok != Connected) Console.WriteLine($"[flagkit] Flagsmith connected={ok}");
        Connected = ok;
        return ok;
    }

    // Flagsmith value (always a string in the .NET SDK) -> schema type.
    private static JsonNode? Coerce(JsonNode? def, string? raw)
    {
        var type = def?["type"]?.GetValue<string>();
        var fallback = def?["defaultValue"]?.DeepClone();
        if (type == "boolean") return null;
        if (string.IsNullOrEmpty(raw)) return fallback;
        try
        {
            return type switch
            {
                "json" => JsonNode.Parse(raw),
                "number" => raw.Contains('.') ? JsonValue.Create(double.Parse(raw, System.Globalization.CultureInfo.InvariantCulture)) : JsonValue.Create(long.Parse(raw)),
                _ => JsonValue.Create(raw),
            };
        }
        catch (Exception e) when (e is JsonException or FormatException or OverflowException)
        {
            return fallback;
        }
    }

    public async Task<JsonObject> Evaluate()
    {
        var flags = new JsonObject();
        foreach (var (name, def) in Schema)
            flags[name] = new JsonObject { ["enabled"] = def?["defaultEnabled"]?.DeepClone(), ["value"] = def?["defaultValue"]?.DeepClone() };
        var source = "offline_fallback";
        FlagsmithClient? client;
        lock (_lock) client = _client;
        if (client != null)
        {
            foreach (var f in (await client.GetEnvironmentFlags()).AllFlags())
            {
                var name = f.GetFeatureName();
                flags[name] = new JsonObject { ["enabled"] = f.Enabled, ["value"] = Coerce(Schema[name], f.Value) };
            }
            source = "local_cache";
        }
        return new JsonObject { ["source"] = source, ["evaluatedAt"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["flags"] = flags };
    }

    // ---- SSE fan-out ------------------------------------------------------------
    public async Task<string> Frame(string trigger, string? changedFlag = null, long? serverTimestamp = null)
    {
        var ev = await Evaluate();
        var payload = new JsonObject
        {
            ["source"] = "live_sse", ["evaluationSource"] = ev["source"]?.DeepClone(), ["trigger"] = trigger,
            ["changedFlag"] = changedFlag, ["serverTimestamp"] = serverTimestamp ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            ["flags"] = ev["flags"]?.DeepClone(),
        };
        return $"event: flag_update\ndata: {payload.ToJsonString()}\n\n";
    }

    public Channel<string> Subscribe()
    {
        var ch = Channel.CreateBounded<string>(new BoundedChannelOptions(16) { FullMode = BoundedChannelFullMode.DropOldest });
        _subscribers[ch] = true;
        return ch;
    }

    public void Unsubscribe(Channel<string> ch) => _subscribers.TryRemove(ch, out _);

    public int Broadcast(string frame)
    {
        foreach (var ch in _subscribers.Keys) ch.Writer.TryWrite(frame);
        return _subscribers.Count;
    }

    // Verifies Flagsmith's X-Flagsmith-Signature (hex HMAC-SHA256) if a secret is set.
    public static bool SignatureValid(byte[] body, string? received)
    {
        var secret = Cfg.Get("FLAGSMITH_WEBHOOK_SECRET");
        if (secret == "") return true;
        if (string.IsNullOrEmpty(received)) return false;
        var expected = Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), body)).ToLowerInvariant();
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(received));
    }

    public static string? ChangedFlagName(byte[] body)
    {
        try
        {
            var data = JsonNode.Parse(body)?["data"];
            return data?["new_state"]?["feature"]?["name"]?.GetValue<string>() ?? data?["previous_state"]?["feature"]?["name"]?.GetValue<string>();
        }
        catch (JsonException) { return null; }
    }
}
