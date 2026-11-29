<?php
/**
 * FlagKit helpers for PHP: Flagsmith evaluation + webhook -> SSE.
 *
 * PHP serves every request in a fresh process, so there is no long-lived
 * in-memory cache. Instead, the environment document is cached on disk:
 * fetched with the server-side key (ser.…) on the webhook, when the key
 * changes, and every 30s. Every request then evaluates it in-process with the
 * official SDK (offline handler = the cached document). SSE streams in any
 * worker notice changes through a small event file.
 */

declare(strict_types=1);

use Flagsmith\Flagsmith;
use Flagsmith\Offline\LocalFileHandler;

const FLAGKIT_REFRESH_SECONDS = 30;

/** process env first, then the project/shared env file (re-read every call) */
function flagkit_config(string $key, string $default = ''): string
{
    $fromEnv = getenv($key);
    if (is_string($fromEnv) && $fromEnv !== '') return $fromEnv;
    foreach ([getenv('FLAGKIT_ENV_FILE') ?: null, __DIR__ . '/.env', __DIR__ . '/../.env'] as $path) {
        if (!$path || !is_file($path)) continue;
        foreach (file($path, FILE_IGNORE_NEW_LINES) as $line) {
            [$name, $value] = array_pad(explode('=', $line, 2), 2, null);
            if ($value !== null && trim($name) === $key) return trim(trim($value), "\"'");
        }
    }
    return $default;
}

function flagkit_schema(): array
{
    static $schema = null;
    if ($schema !== null) return $schema;
    foreach ([getenv('FLAGKIT_SCHEMA_PATH') ?: null, __DIR__ . '/flags.schema.json', __DIR__ . '/../flags.schema.json'] as $path) {
        if ($path && is_file($path)) return $schema = json_decode(file_get_contents($path), true) ?: [];
    }
    return $schema = [];
}

/** Shared state directory (one per project) used by all worker processes. */
function flagkit_state(string $file): string
{
    $dir = getenv('FLAGKIT_STATE_DIR') ?: sys_get_temp_dir() . '/flagkit-' . md5(__DIR__);
    if (!is_dir($dir)) @mkdir($dir, 0777, true);
    return "$dir/$file";
}

function flagkit_read_json(string $file, $default = [])
{
    $path = flagkit_state($file);
    clearstatcache(true, $path);
    $data = is_file($path) ? json_decode((string) @file_get_contents($path), true) : null;
    return $data ?? $default;
}

function flagkit_write_json(string $file, $data): void
{
    $path = flagkit_state($file);
    $tmp = $path . '.' . getmypid() . '.tmp';
    file_put_contents($tmp, json_encode($data));
    rename($tmp, $path); // atomic: readers never see half a file
}

function flagkit_now_ms(): int
{
    return (int) floor(microtime(true) * 1000);
}

/** Records a change so every SSE stream (in any worker) pushes a fresh frame. */
function flagkit_publish(string $trigger, ?string $changedFlag, ?int $serverTimestamp = null): void
{
    $event = flagkit_read_json('event.json', ['seq' => 0]);
    flagkit_write_json('event.json', [
        'seq' => $event['seq'] + 1, 'trigger' => $trigger, 'changedFlag' => $changedFlag,
        'serverTimestamp' => $serverTimestamp ?? flagkit_now_ms(),
    ]);
}

/**
 * Fetches the environment document with the server-side key and caches it.
 * $force: refresh now (webhook); otherwise only when stale or the key changed.
 */
function flagkit_refresh(bool $force = false): bool
{
    $key = flagkit_config('FLAGSMITH_SERVER_KEY');
    $meta = flagkit_read_json('meta.json');
    if ($key === '') return false;
    $keyChanged = ($meta['key'] ?? null) !== $key;
    $age = time() - ($meta['checkedAt'] ?? 0);
    $stale = $age >= (($meta['connected'] ?? false) ? FLAGKIT_REFRESH_SECONDS : 3);
    if (!$force && !$keyChanged && !$stale) return (bool) ($meta['connected'] ?? false);

    $lock = fopen(flagkit_state('refresh.lock'), 'c');
    if (!$force && !flock($lock, LOCK_EX | LOCK_NB)) return (bool) ($meta['connected'] ?? false); // another worker is on it
    if ($force) flock($lock, LOCK_EX);

    try {
        if ($keyChanged) @unlink(flagkit_state('environment.json')); // never serve another project's flags
        $apiUrl = rtrim(flagkit_config('FLAGSMITH_API_URL', 'http://localhost:8000/api/v1/'), '/') . '/';
        $context = stream_context_create(['http' => [
            'header' => "X-Environment-Key: $key\r\n", 'timeout' => 5, 'ignore_errors' => true,
        ]]);
        $body = @file_get_contents($apiUrl . 'environment-document/', false, $context);
        $headers = function_exists('http_get_last_response_headers') ? (http_get_last_response_headers() ?? []) : ($http_response_header ?? []);
        $status = isset($headers[0]) && preg_match('/\s(\d{3})\s/', $headers[0], $m) ? (int) $m[1] : 0;
        $ok = $body !== false && $status === 200;

        if ($ok) {
            $hash = md5($body);
            $path = flagkit_state('environment.json');
            file_put_contents("$path.tmp", $body);
            rename("$path.tmp", $path);
            if (!$keyChanged && ($meta['hash'] ?? null) !== $hash && !$force) flagkit_publish('poll', null); // changed without a webhook
            $meta = ['key' => $key, 'connected' => true, 'loadedAt' => gmdate('c'), 'checkedAt' => time(), 'hash' => $hash];
        } else {
            $meta = ['key' => $key, 'connected' => false, 'loadedAt' => $keyChanged ? null : ($meta['loadedAt'] ?? null), 'checkedAt' => time(), 'hash' => $meta['hash'] ?? null];
        }
        flagkit_write_json('meta.json', $meta);
        return $ok;
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

/** Flagsmith value -> schema type (JSON strings parsed, numbers cast). */
function flagkit_coerce(?array $def, $raw)
{
    if (!$def) return $raw;
    if ($def['type'] === 'boolean') return null;
    if ($raw === null || $raw === '') return $def['defaultValue'];
    switch ($def['type']) {
        case 'json':
            $value = is_string($raw) ? json_decode($raw, true) : $raw;
            return $value ?? $def['defaultValue'];
        case 'number':
            return is_numeric($raw) ? $raw + 0 : $def['defaultValue'];
        default:
            return (string) $raw;
    }
}

/** ['source', 'evaluatedAt', 'flags'] */
function flagkit_evaluate(): array
{
    $schema = flagkit_schema();
    $flags = [];
    foreach ($schema as $name => $def) $flags[$name] = ['enabled' => $def['defaultEnabled'], 'value' => $def['defaultValue']];
    $source = 'offline_fallback';
    $path = flagkit_state('environment.json');
    clearstatcache(true, $path);
    if (is_file($path)) {
        try {
            $flagsmith = new Flagsmith(offlineMode: true, offlineHandler: new LocalFileHandler($path));
            foreach ($flagsmith->getEnvironmentFlags()->allFlags() as $flag) {
                $name = $flag->getFeatureName();
                $flags[$name] = ['enabled' => $flag->getEnabled(), 'value' => flagkit_coerce($schema[$name] ?? null, $flag->getValue())];
            }
            $source = 'local_cache';
        } catch (Throwable $e) {
            error_log('[flagkit] evaluation failed: ' . $e->getMessage());
        }
    }
    return ['source' => $source, 'evaluatedAt' => flagkit_now_ms(), 'flags' => (object) $flags];
}

function flagkit_frame(string $trigger, ?string $changedFlag = null, ?int $serverTimestamp = null): string
{
    $ev = flagkit_evaluate();
    $payload = [
        'source' => 'live_sse', 'evaluationSource' => $ev['source'], 'trigger' => $trigger,
        'changedFlag' => $changedFlag, 'serverTimestamp' => $serverTimestamp ?? flagkit_now_ms(), 'flags' => $ev['flags'],
    ];
    return "event: flag_update\ndata: " . json_encode($payload) . "\n\n";
}

/** Verifies Flagsmith's X-Flagsmith-Signature (hex HMAC-SHA256) if a secret is set. */
function flagkit_signature_valid(string $body, ?string $received): bool
{
    $secret = flagkit_config('FLAGSMITH_WEBHOOK_SECRET');
    if ($secret === '') return true;
    return $received !== null && hash_equals(hash_hmac('sha256', $body, $secret), $received);
}

function flagkit_changed_flag_name(string $body): ?string
{
    $data = json_decode($body, true)['data'] ?? [];
    return $data['new_state']['feature']['name'] ?? $data['previous_state']['feature']['name'] ?? null;
}
