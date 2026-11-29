package flagkit;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.javalin.Javalin;
import io.javalin.http.Context;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * FlagKit Java backend (Javalin). Same API as every FlagKit backend:
 *
 *   GET  /api/health              Flagsmith connection status
 *   GET  /api/flags               server-side local evaluation snapshot
 *   GET  /api/flags/stream        SSE: pushes `flag_update` on every change
 *   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh cache -> SSE
 *   POST /api/launch              Mission Control only: ignition, guarded by `launch_enabled`
 *   GET  /api/launches            Mission Control only: mission log (in-memory)
 *
 * The Mission Control routes are registered when the project's
 * flags.schema.json contains `launch_enabled` (Full Showcase template).
 */
public final class App {
    private static void json(Context ctx, int status, Object body) {
        ctx.status(status).contentType("application/json").result(body instanceof JsonNode n ? n.toString() : FlagService.JSON.valueToTree(body).toString());
    }

    /** Reusable route guard: returns the evaluated flags, or null after answering 403. */
    private static JsonNode requireFlag(FlagService flags, Context ctx, String name) {
        JsonNode evaluated = flags.evaluate().get("flags");
        if (!evaluated.path(name).path("enabled").asBoolean(false)) {
            json(ctx, 403, Map.of("error", "Feature disabled", "flag", name));
            return null;
        }
        return evaluated;
    }

    public static void main(String[] args) {
        FlagService flags = new FlagService();
        flags.start();
        String[] origins = FlagService.config("CORS_ORIGIN", "http://localhost:5173,http://localhost:3000").split(",");

        Javalin app = Javalin.create(config -> {
            config.showJavalinBanner = false;
            config.useVirtualThreads = true;
            config.bundledPlugins.enableCors(cors -> cors.addRule(rule -> {
                for (String origin : origins) rule.allowHost(origin.trim());
            }));
        });

        app.get("/api/health", ctx -> {
            ObjectNode h = FlagService.JSON.createObjectNode();
            h.put("status", "ok");
            h.put("flagsmithConnected", flags.isConnected());
            h.put("cacheLoadedAt", flags.cacheLoadedAt());
            json(ctx, 200, h);
        });

        app.get("/api/flags", ctx -> json(ctx, 200, flags.evaluate()));

        // Plain streaming handler (works for EventSource *and* curl); each open
        // stream parks a virtual thread on its queue.
        app.get("/api/flags/stream", ctx -> {
            ctx.res().setContentType("text/event-stream");
            ctx.res().setHeader("Cache-Control", "no-cache");
            OutputStream out = ctx.res().getOutputStream();
            BlockingQueue<String> queue = flags.subscribe();
            try {
                out.write(("retry: 3000\n\n" + flags.frame("connect", null, null)).getBytes(StandardCharsets.UTF_8));
                out.flush();
                while (true) {
                    String frame = queue.poll(20, TimeUnit.SECONDS);
                    out.write((frame == null ? ": ping\n\n" : frame).getBytes(StandardCharsets.UTF_8));
                    out.flush();
                }
            } catch (IOException | InterruptedException e) {
                // client went away
            } finally {
                flags.unsubscribe(queue);
            }
        });

        app.post("/api/flagsmith/webhook", ctx -> {
            long receivedAt = System.currentTimeMillis();
            byte[] body = ctx.bodyAsBytes();
            if (!FlagService.signatureValid(body, ctx.header("X-Flagsmith-Signature"))) {
                json(ctx, 401, Map.of("error", "Invalid webhook signature"));
                return;
            }
            String changed = FlagService.changedFlagName(body);
            boolean refreshed = flags.refresh();
            int clients = flags.broadcast(flags.frame("webhook", changed, receivedAt));
            System.out.printf("[webhook] %s: refreshed=%s, pushed to %d client(s)%n", changed, refreshed, clients);
            ObjectNode r = FlagService.JSON.createObjectNode();
            r.put("ok", true);
            r.put("refreshed", refreshed);
            r.put("changedFlag", changed);
            r.put("clients", clients);
            json(ctx, 200, r);
        });

        // ---- Mission Control (Full Showcase) ----------------------------------------
        if (flags.schema.has("launch_enabled")) {
            List<ObjectNode> launches = new ArrayList<>();

            app.get("/api/launches", ctx -> {
                ArrayNode latest = FlagService.JSON.createArrayNode();
                synchronized (launches) {
                    for (int i = launches.size() - 1; i >= 0 && latest.size() < 10; i--) latest.add(launches.get(i));
                }
                json(ctx, 200, latest);
            });

            // Ignition at T-0: the go/no-go is re-checked here by server-side local evaluation.
            app.post("/api/launch", ctx -> {
                JsonNode evaluated = requireFlag(flags, ctx, "launch_enabled");
                if (evaluated == null) return;
                JsonNode body;
                try {
                    body = FlagService.JSON.readTree(ctx.body());
                } catch (Exception e) {
                    body = FlagService.JSON.createObjectNode();
                }
                String mission = body.path("mission").asText("").trim();
                if (mission.length() > 60) mission = mission.substring(0, 60);
                synchronized (launches) {
                    ObjectNode record = FlagService.JSON.createObjectNode();
                    record.put("id", launches.size() + 1);
                    record.put("mission", mission.isEmpty() ? "Hello Flagsmith" : mission);
                    // countdown_seconds OFF = instant launch
                    JsonNode countdown = evaluated.path("countdown_seconds");
                    if (countdown.path("enabled").asBoolean(false)) record.set("countdownSeconds", countdown.path("value"));
                    else record.put("countdownSeconds", 0);
                    record.put("role", "crew".equals(body.path("role").asText()) ? "crew" : "visitor");
                    record.put("createdAt", System.currentTimeMillis());
                    launches.add(record);
                    json(ctx, 201, record);
                }
            });
        }

        app.start(4000);
        System.out.println("[http] FlagKit Java listening on http://localhost:4000");
    }
}
