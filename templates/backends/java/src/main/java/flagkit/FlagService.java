package flagkit;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.flagsmith.FlagsmithClient;
import com.flagsmith.config.FlagsmithConfig;
import com.flagsmith.models.BaseFlag;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * FlagKit helpers for Java: Flagsmith local evaluation + webhook -> SSE.
 *
 * Uses the official flagsmith-java-client with local evaluation, so flags are
 * evaluated in-process from a cached environment document. The server-side key
 * (ser.…) is read from the shared env file and picked up (or switched) as soon
 * as bootstrap writes it. Until the first fetch, flags fall back to the
 * defaults in flags.schema.json.
 */
public final class FlagService {
    public static final ObjectMapper JSON = new ObjectMapper();

    public final JsonNode schema = loadSchema();
    private final Map<BlockingQueue<String>, Boolean> subscribers = new ConcurrentHashMap<>();
    private volatile FlagsmithClient client;
    private volatile String key;
    private volatile boolean connected;
    private volatile Instant loadedAt;

    /** process env first, then the project/shared env file (re-read every call). */
    public static String config(String name, String fallback) {
        String fromEnv = System.getenv(name);
        if (fromEnv != null && !fromEnv.isEmpty()) return fromEnv;
        for (String path : new String[] {System.getenv("FLAGKIT_ENV_FILE"), ".env", "../.env"}) {
            if (path == null || !Files.exists(Path.of(path))) continue;
            try {
                for (String line : Files.readAllLines(Path.of(path))) {
                    int i = line.indexOf('=');
                    if (i > 0 && line.substring(0, i).trim().equals(name)) {
                        return line.substring(i + 1).trim().replaceAll("^[\"']|[\"']$", "");
                    }
                }
            } catch (Exception ignored) {
                // unreadable file: try the next one
            }
        }
        return fallback;
    }

    private static JsonNode loadSchema() {
        for (String path : new String[] {System.getenv("FLAGKIT_SCHEMA_PATH"), "flags.schema.json", "../flags.schema.json"}) {
            try {
                if (path != null && Files.exists(Path.of(path))) return JSON.readTree(Files.readString(Path.of(path)));
            } catch (Exception ignored) {
                // invalid file: try the next one
            }
        }
        System.out.println("[flagkit] flags.schema.json not found: no offline defaults");
        return JsonNodeFactory.instance.objectNode();
    }

    public boolean isConnected() { return connected; }

    public String cacheLoadedAt() { return loadedAt == null ? null : loadedAt.toString(); }

    /** Watches the env file: creates/switches the client, refreshes, retries while Flagsmith is down. */
    public void start() {
        Thread.ofVirtual().start(() -> {
            for (int tick = 0; ; tick++) {
                String newKey = config("FLAGSMITH_SERVER_KEY", "");
                if (!newKey.isEmpty() && !newKey.equals(key)) switchClient(newKey);
                else if (key != null && (!connected || tick % 10 == 0)) refresh();
                try { Thread.sleep(3000); } catch (InterruptedException e) { return; }
            }
        });
    }

    private void switchClient(String newKey) {
        String apiUrl = config("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/");
        System.out.println("[flagkit] Local evaluation client -> " + apiUrl);
        FlagsmithClient previous = client;
        client = FlagsmithClient.newBuilder()
            .setApiKey(newKey)
            .withConfiguration(FlagsmithConfig.newBuilder()
                .baseUri(apiUrl)
                .withLocalEvaluation(true)
                .withEnvironmentRefreshIntervalSeconds(30)
                .build())
            .build();
        key = newKey;
        connected = false;
        loadedAt = null;
        if (previous != null) previous.close();
        refresh();
    }

    /**
     * Re-fetch the environment document now (called by the webhook).
     * updateEnvironment() logs instead of throwing, but replaces the evaluation
     * context on success, so a changed context object means "refreshed".
     */
    public synchronized boolean refresh() {
        FlagsmithClient c = client;
        if (c == null) return false;
        Object before = c.getEvaluationContext();
        c.updateEnvironment();
        Object after = c.getEvaluationContext();
        boolean ok = after != null && after != before;
        if (ok != connected) System.out.println("[flagkit] Flagsmith connected=" + ok);
        connected = ok;
        if (ok) loadedAt = Instant.now();
        return ok;
    }

    /** Flagsmith value -> schema type (JSON strings parsed, numbers cast). */
    private JsonNode coerce(JsonNode def, Object raw) {
        JsonNode fallback = def == null ? null : def.get("defaultValue");
        String type = def == null ? "" : def.path("type").asText();
        if (type.equals("boolean")) return null;
        String s = raw == null ? "" : raw.toString();
        if (s.isEmpty()) return fallback;
        try {
            return switch (type) {
                case "json" -> JSON.readTree(s);
                case "number" -> s.contains(".") ? JsonNodeFactory.instance.numberNode(Double.parseDouble(s)) : JsonNodeFactory.instance.numberNode(Long.parseLong(s));
                default -> JsonNodeFactory.instance.textNode(s);
            };
        } catch (Exception e) {
            return fallback;
        }
    }

    /** { source, evaluatedAt, flags } */
    public ObjectNode evaluate() {
        ObjectNode flags = JSON.createObjectNode();
        schema.properties().forEach(e -> {
            ObjectNode f = flags.putObject(e.getKey());
            f.set("enabled", e.getValue().get("defaultEnabled"));
            f.set("value", e.getValue().get("defaultValue"));
        });
        String source = "offline_fallback";
        FlagsmithClient c = client;
        if (c != null && loadedAt != null) {
            try {
                List<BaseFlag> all = c.getEnvironmentFlags().getAllFlags();
                for (BaseFlag f : all) {
                    ObjectNode node = flags.putObject(f.getFeatureName());
                    node.put("enabled", Boolean.TRUE.equals(f.getEnabled()));
                    node.set("value", coerce(schema.get(f.getFeatureName()), f.getValue()));
                }
                source = "local_cache";
            } catch (Exception e) {
                System.out.println("[flagkit] Local evaluation failed: " + e.getMessage());
            }
        }
        ObjectNode result = JSON.createObjectNode();
        result.put("source", source);
        result.put("evaluatedAt", System.currentTimeMillis());
        result.set("flags", flags);
        return result;
    }

    // ---- SSE fan-out ------------------------------------------------------------
    /** One complete `flag_update` SSE frame. */
    public String frame(String trigger, String changedFlag, Long serverTimestamp) {
        ObjectNode ev = evaluate();
        ObjectNode p = JSON.createObjectNode();
        p.put("source", "live_sse");
        p.set("evaluationSource", ev.get("source"));
        p.put("trigger", trigger);
        p.put("changedFlag", changedFlag);
        p.put("serverTimestamp", serverTimestamp == null ? System.currentTimeMillis() : serverTimestamp);
        p.set("flags", ev.get("flags"));
        return "event: flag_update\ndata: " + p + "\n\n";
    }

    public BlockingQueue<String> subscribe() {
        BlockingQueue<String> queue = new LinkedBlockingQueue<>();
        subscribers.put(queue, true);
        return queue;
    }

    public void unsubscribe(BlockingQueue<String> queue) { subscribers.remove(queue); }

    public int broadcast(String frame) {
        subscribers.keySet().forEach(q -> q.offer(frame));
        return subscribers.size();
    }

    /** Verifies Flagsmith's X-Flagsmith-Signature (hex HMAC-SHA256) if a secret is set. */
    public static boolean signatureValid(byte[] body, String received) {
        String secret = config("FLAGSMITH_WEBHOOK_SECRET", "");
        if (secret.isEmpty()) return true;
        if (received == null) return false;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String expected = HexFormat.of().formatHex(mac.doFinal(body));
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), received.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            return false;
        }
    }

    public static String changedFlagName(byte[] body) {
        try {
            JsonNode data = JSON.readTree(body).path("data");
            for (String state : new String[] {"new_state", "previous_state"}) {
                JsonNode name = data.path(state).path("feature").path("name");
                if (name.isTextual()) return name.asText();
            }
        } catch (Exception ignored) {
            // not JSON
        }
        return null;
    }
}
