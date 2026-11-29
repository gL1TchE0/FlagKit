// FlagKit .NET backend (ASP.NET Core minimal API). Same API as every FlagKit backend:
//
//   GET  /api/health              Flagsmith connection status
//   GET  /api/flags               server-side evaluation snapshot (SDK engine, in-process)
//   GET  /api/flags/stream        SSE: pushes `flag_update` on every change
//   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh cache -> SSE
//   POST /api/launch              Mission Control only: ignition, guarded by `launch_enabled`
//   GET  /api/launches            Mission Control only: mission log (in-memory)
//
// The Mission Control routes are mapped when the project's flags.schema.json
// contains `launch_enabled` (Full Showcase template).
using System.Text.Json.Nodes;

var builder = WebApplication.CreateBuilder(args);
builder.Logging.SetMinimumLevel(LogLevel.Warning);
var origins = Cfg.Get("CORS_ORIGIN", "http://localhost:5173,http://localhost:3000").Split(',', StringSplitOptions.TrimEntries);
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod()));
var app = builder.Build();
app.UseCors();

var flags = new FlagService();
flags.Start();

// Reusable route guard: 403 unless the flag is ON.
async Task<(JsonObject? Flags, IResult? Denied)> RequireFlag(string name)
{
    var evaluated = (await flags.Evaluate())["flags"]!.AsObject();
    var enabled = evaluated[name]?["enabled"]?.GetValue<bool>() == true;
    return enabled ? (evaluated, null) : (null, Results.Json(new { error = "Feature disabled", flag = name }, statusCode: 403));
}

app.MapGet("/api/health", () => Results.Json(new { status = "ok", flagsmithConnected = flags.Connected, cacheLoadedAt = flags.CacheLoadedAt }));

app.MapGet("/api/flags", async () => Results.Text((await flags.Evaluate()).ToJsonString(), "application/json"));

app.MapGet("/api/flags/stream", async (HttpContext ctx) =>
{
    ctx.Response.Headers.ContentType = "text/event-stream";
    ctx.Response.Headers.CacheControl = "no-cache";
    var ch = flags.Subscribe();
    try
    {
        await ctx.Response.WriteAsync("retry: 3000\n\n" + await flags.Frame("connect"));
        await ctx.Response.Body.FlushAsync();
        while (!ctx.RequestAborted.IsCancellationRequested)
        {
            using var heartbeat = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted);
            heartbeat.CancelAfter(TimeSpan.FromSeconds(20));
            string frame;
            try { frame = await ch.Reader.ReadAsync(heartbeat.Token); }
            catch (OperationCanceledException) when (!ctx.RequestAborted.IsCancellationRequested) { frame = ": ping\n\n"; }
            await ctx.Response.WriteAsync(frame);
            await ctx.Response.Body.FlushAsync();
        }
    }
    catch (OperationCanceledException) { /* client went away */ }
    finally { flags.Unsubscribe(ch); }
});

app.MapPost("/api/flagsmith/webhook", async (HttpRequest req) =>
{
    var receivedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    using var buffer = new MemoryStream();
    await req.Body.CopyToAsync(buffer);
    var body = buffer.ToArray();
    if (!FlagService.SignatureValid(body, req.Headers["X-Flagsmith-Signature"]))
        return Results.Json(new { error = "Invalid webhook signature" }, statusCode: 401);
    var changed = FlagService.ChangedFlagName(body);
    var refreshed = await flags.Refresh();
    var clients = flags.Broadcast(await flags.Frame("webhook", changed, receivedAt));
    Console.WriteLine($"[webhook] {changed}: refreshed={refreshed}, pushed to {clients} client(s)");
    return Results.Json(new { ok = true, refreshed, changedFlag = changed, clients });
});

// ---- Mission Control (Full Showcase) ------------------------------------------
if (flags.Schema.ContainsKey("launch_enabled"))
{
    var launches = new List<JsonObject>();

    app.MapGet("/api/launches", () =>
    {
        lock (launches) return Results.Text(new JsonArray(launches.AsEnumerable().Reverse().Take(10).Select(l => (JsonNode)l.DeepClone()).ToArray()).ToJsonString(), "application/json");
    });

    // Ignition at T-0: the go/no-go is re-checked here by server-side evaluation.
    app.MapPost("/api/launch", async (HttpRequest req) =>
    {
        var (evaluated, denied) = await RequireFlag("launch_enabled");
        if (denied != null) return denied;
        JsonNode? body = null;
        try { body = await JsonNode.ParseAsync(req.Body); } catch (System.Text.Json.JsonException) { }
        var mission = (body?["mission"]?.GetValue<string>() ?? "").Trim();
        if (mission.Length > 60) mission = mission[..60];
        lock (launches)
        {
            var record = new JsonObject
            {
                ["id"] = launches.Count + 1,
                ["mission"] = mission == "" ? "Hello Flagsmith" : mission,
                // countdown_seconds OFF = instant launch
                ["countdownSeconds"] = evaluated!["countdown_seconds"]?["enabled"]?.GetValue<bool>() == true
                    ? evaluated["countdown_seconds"]?["value"]?.DeepClone()
                    : 0,
                ["role"] = body?["role"]?.GetValue<string>() == "crew" ? "crew" : "visitor",
                ["createdAt"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            };
            launches.Add(record);
            return Results.Text(record.ToJsonString(), "application/json", statusCode: 201);
        }
    });
}

Console.WriteLine("[http] FlagKit .NET listening on http://localhost:4000");
app.Run("http://0.0.0.0:4000");
