<?php
/**
 * FlagKit PHP backend (router for PHP's built-in multi-worker server).
 * Same API as every FlagKit backend:
 *
 *   GET  /api/health              Flagsmith connection status
 *   GET  /api/flags               server-side evaluation snapshot (SDK engine, in-process)
 *   GET  /api/flags/stream        SSE: pushes `flag_update` on every change
 *   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh cache -> SSE
 *   POST /api/launch              Mission Control only: ignition, guarded by `launch_enabled`
 *   GET  /api/launches            Mission Control only: mission log
 *
 * The Mission Control routes respond when the project's flags.schema.json
 * contains `launch_enabled` (Full Showcase template).
 */

declare(strict_types=1);

require __DIR__ . '/vendor/autoload.php';
require __DIR__ . '/flagkit.php';

function json_response(int $status, $body): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode($body);
}

/** Reusable route guard: returns the evaluated flags, or null after answering 403. */
function require_flag(string $name): ?array
{
    $flags = (array) flagkit_evaluate()['flags'];
    if (($flags[$name]['enabled'] ?? false) !== true) {
        json_response(403, ['error' => 'Feature disabled', 'flag' => $name]);
        return null;
    }
    return $flags;
}

// ---- CORS (React :5173, Next.js :3000) -------------------------------------------
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowed = array_map('trim', explode(',', flagkit_config('CORS_ORIGIN', 'http://localhost:5173,http://localhost:3000')));
if (in_array($origin, $allowed, true)) {
    header("Access-Control-Allow-Origin: $origin");
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
}
$method = $_SERVER['REQUEST_METHOD'];
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($method === 'OPTIONS') {
    http_response_code(204);
    return;
}

flagkit_refresh(); // cheap no-op unless the cache is stale or the key changed
$showcase = array_key_exists('launch_enabled', flagkit_schema());

switch ("$method $path") {
    case 'GET /api/health':
        $meta = flagkit_read_json('meta.json');
        json_response(200, ['status' => 'ok', 'flagsmithConnected' => (bool) ($meta['connected'] ?? false), 'cacheLoadedAt' => $meta['loadedAt'] ?? null]);
        break;

    case 'GET /api/flags':
        json_response(200, flagkit_evaluate());
        break;

    case 'GET /api/flags/stream':
        set_time_limit(0);
        header('Content-Type: text/event-stream');
        header('Cache-Control: no-cache');
        header('X-Accel-Buffering: no');
        while (ob_get_level() > 0) ob_end_flush();
        $subscriber = flagkit_state('sse-' . getmypid() . '-' . bin2hex(random_bytes(4)));
        touch($subscriber);
        try {
            echo "retry: 3000\n\n", flagkit_frame('connect');
            flush();
            $seen = flagkit_read_json('event.json', ['seq' => 0])['seq'];
            $lastWrite = time();
            while (!connection_aborted()) {
                usleep(200_000); // poll the shared event file 5x/second
                $event = flagkit_read_json('event.json', ['seq' => 0]);
                if ($event['seq'] !== $seen) {
                    $seen = $event['seq'];
                    echo flagkit_frame($event['trigger'], $event['changedFlag'] ?? null, $event['serverTimestamp'] ?? null);
                } elseif (time() - $lastWrite >= 20) {
                    echo ": ping\n\n"; // heartbeat (also how we notice a closed connection)
                    flagkit_refresh();
                } else {
                    continue;
                }
                $lastWrite = time();
                flush();
            }
        } finally {
            @unlink($subscriber);
        }
        break;

    case 'POST /api/flagsmith/webhook':
        $receivedAt = flagkit_now_ms();
        $body = (string) file_get_contents('php://input');
        if (!flagkit_signature_valid($body, $_SERVER['HTTP_X_FLAGSMITH_SIGNATURE'] ?? null)) {
            json_response(401, ['error' => 'Invalid webhook signature']);
            break;
        }
        $changed = flagkit_changed_flag_name($body);
        $refreshed = flagkit_refresh(true);
        flagkit_publish('webhook', $changed, $receivedAt);
        $clients = count(glob(flagkit_state('sse-*')) ?: []);
        error_log("[webhook] $changed: refreshed=" . json_encode($refreshed) . ", $clients SSE client(s)");
        json_response(200, ['ok' => true, 'refreshed' => $refreshed, 'changedFlag' => $changed, 'clients' => $clients]);
        break;

    // ---- Mission Control (Full Showcase) ------------------------------------------
    case 'GET /api/launches':
        if (!$showcase) { json_response(404, ['error' => 'Not found']); break; }
        json_response(200, array_slice(array_reverse(flagkit_read_json('launches.json')), 0, 10));
        break;

    case 'POST /api/launch': // ignition at T-0: the go/no-go is re-checked here
        if (!$showcase) { json_response(404, ['error' => 'Not found']); break; }
        $flags = require_flag('launch_enabled');
        if ($flags === null) break;
        $input = json_decode((string) file_get_contents('php://input'), true) ?: [];
        $mission = mb_substr(trim((string) ($input['mission'] ?? '')), 0, 60);
        $lock = fopen(flagkit_state('launches.lock'), 'c');
        flock($lock, LOCK_EX);
        $launches = flagkit_read_json('launches.json');
        $record = [
            'id' => count($launches) + 1, 'mission' => $mission === '' ? 'Hello Flagsmith' : $mission,
            // countdown_seconds OFF = instant launch
            'countdownSeconds' => ($flags['countdown_seconds']['enabled'] ?? false) ? ($flags['countdown_seconds']['value'] ?? null) : 0,
            'role' => ($input['role'] ?? '') === 'crew' ? 'crew' : 'visitor', 'createdAt' => flagkit_now_ms(),
        ];
        $launches[] = $record;
        flagkit_write_json('launches.json', $launches);
        flock($lock, LOCK_UN);
        json_response(201, $record);
        break;

    default:
        json_response(404, ['error' => 'Not found']);
}
