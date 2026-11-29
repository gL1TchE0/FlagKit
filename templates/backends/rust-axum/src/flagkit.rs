//! FlagKit helpers for Axum: Flagsmith local evaluation + webhook -> SSE.
//!
//! - Uses the official `flagsmith` crate with `enable_local_evaluation`, so
//!   flags are evaluated in-process from a cached environment document.
//! - The crate's HTTP client is *blocking*, so the client lives on its own
//!   thread and async handlers call it through `spawn_blocking`.
//! - The server-side key (`ser.…`) is read from the shared env file as soon
//!   as bootstrap writes it; until the first fetch, flags fall back to the
//!   defaults in shared/flags.schema.json.
#![allow(dead_code)] // shared by Minimal and Showcase; Minimal doesn't use the SSE helpers

use std::env;
use std::fs;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use flagsmith::{Flagsmith, FlagsmithOptions};
use hmac::{Hmac, Mac};
use serde_json::{json, Map, Value};
use sha2::Sha256;
use tokio::sync::broadcast;

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// process.env first, then the shared env file (re-read on every call).
pub fn config(key: &str, default: &str) -> String {
    if let Ok(v) = env::var(key) {
        if !v.is_empty() {
            return v;
        }
    }
    let candidates = [
        env::var("FLAGKIT_ENV_FILE").unwrap_or_default(),
        ".env".into(),
        "../.env".into(), // workspace/<project>/.env when run from backend/
    ];
    for path in &candidates {
        if path.is_empty() {
            continue;
        }
        if let Ok(text) = fs::read_to_string(path) {
            for line in text.lines() {
                if let Some((name, value)) = line.split_once('=') {
                    if name.trim() == key {
                        return value.trim().trim_matches(|c| c == '"' || c == '\'').to_string();
                    }
                }
            }
        }
    }
    default.to_string()
}

fn load_schema() -> Map<String, Value> {
    let custom = env::var("FLAGKIT_SCHEMA_PATH").unwrap_or_default();
    let candidates = [
        custom.as_str(),
        "flags.schema.json",
        "../flags.schema.json", // workspace/<project>/flags.schema.json
        "../../../shared/flags.schema.json",
    ];
    for path in &candidates {
        if path.is_empty() {
            continue;
        }
        if let Ok(text) = fs::read_to_string(path) {
            if let Ok(val) = serde_json::from_str(&text) {
                return val;
            }
        }
    }
    panic!("Could not find or parse flags.schema.json");
}

/// Raw Flagsmith value -> schema type (JSON strings parsed, numbers cast).
fn coerce(def: &Value, raw: &str) -> Value {
    let default = def["defaultValue"].clone();
    match def["type"].as_str() {
        Some("boolean") => Value::Null,
        _ if raw.is_empty() => default,
        Some("json") => serde_json::from_str(raw).unwrap_or(default),
        Some("number") => raw.parse::<i64>().map(Value::from).or_else(|_| raw.parse::<f64>().map(Value::from)).unwrap_or(default),
        _ => Value::String(raw.to_string()),
    }
}

pub struct FlagService {
    client: Mutex<Option<Flagsmith>>,
    connected: AtomicBool,
    loaded_at: AtomicU64,
    schema: Map<String, Value>,
    pub events: broadcast::Sender<String>,
}

impl FlagService {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            client: Mutex::new(None),
            connected: AtomicBool::new(false),
            loaded_at: AtomicU64::new(0),
            schema: load_schema(),
            events: broadcast::channel(64).0,
        })
    }

    /// Background thread: creates the client once the key exists, then keeps
    /// the cache fresh (and retries quickly while Flagsmith is unreachable).
    pub fn start(self: &Arc<Self>) {
        let svc = Arc::clone(self);
        thread::spawn(move || {
            let mut tick = 0u64;
            let mut current_key = String::new();
            loop {
                // (Re)create the client whenever bootstrap writes a different key,
                // e.g. after switching to another FlagKit project. Safe to drop the
                // old blocking client here: this is a plain thread, not the async runtime.
                let key = config("FLAGSMITH_SERVER_KEY", "");
                if !key.is_empty() && key != current_key {
                    let api_url = config("FLAGSMITH_API_URL", "http://localhost:8000/api/v1/");
                    println!("[flagkit] Local evaluation client -> {api_url}");
                    let options = FlagsmithOptions {
                        api_url,
                        enable_local_evaluation: true,
                        environment_refresh_interval_mills: 30_000,
                        request_timeout_seconds: 5,
                        ..Default::default()
                    };
                    let client = Flagsmith::new(key.clone(), options);
                    svc.reset();
                    *svc.client.lock().unwrap() = Some(client);
                    current_key = key;
                    svc.refresh();
                } else if !current_key.is_empty() && (!svc.connected.load(Ordering::Relaxed) || tick % 10 == 0) {
                    svc.refresh();
                }
                tick += 1;
                thread::sleep(Duration::from_secs(3));
            }
        });
    }

    /// Forget the previous project's cache before switching clients.
    fn reset(&self) {
        self.connected.store(false, Ordering::Relaxed);
        self.loaded_at.store(0, Ordering::Relaxed);
    }

    pub fn is_connected(&self) -> bool {
        self.connected.load(Ordering::Relaxed)
    }

    pub fn cache_loaded_at(&self) -> Option<u64> {
        Some(self.loaded_at.load(Ordering::Relaxed)).filter(|t| *t > 0)
    }

    /// Re-fetches the environment document now. Blocking.
    pub fn refresh(&self) -> bool {
        let mut guard = self.client.lock().unwrap();
        let Some(client) = guard.as_mut() else { return false };
        let ok = client.update_environment().is_ok();
        if ok != self.connected.swap(ok, Ordering::Relaxed) {
            println!("[flagkit] Flagsmith {}", if ok { "connected: environment cached in RAM" } else { "unreachable" });
        }
        if ok {
            self.loaded_at.store(now_ms(), Ordering::Relaxed);
        }
        ok
    }

    fn defaults(&self) -> Map<String, Value> {
        self.schema
            .iter()
            .map(|(name, def)| (name.clone(), json!({ "enabled": def["defaultEnabled"], "value": def["defaultValue"] })))
            .collect()
    }

    /// `{ source, evaluatedAt, flags }`. Blocking (in-memory once cached).
    pub fn evaluate(&self) -> Value {
        let mut flags = self.defaults();
        let mut source = "offline_fallback";
        if self.cache_loaded_at().is_some() {
            if let Some(client) = self.client.lock().unwrap().as_ref() {
                if let Ok(evaluated) = client.get_environment_flags() {
                    source = "local_cache";
                    for f in evaluated.all_flags() {
                        let value = coerce(self.schema.get(&f.feature_name).unwrap_or(&Value::Null), &f.value.value);
                        flags.insert(f.feature_name.clone(), json!({ "enabled": f.enabled, "value": value }));
                    }
                }
            }
        }
        json!({ "source": source, "evaluatedAt": now_ms(), "flags": flags })
    }

    /// JSON payload of one `flag_update` SSE event. Blocking.
    pub fn frame(&self, trigger: &str, changed_flag: Option<String>, server_timestamp: Option<u64>) -> String {
        let ev = self.evaluate();
        json!({
            "source": "live_sse",
            "evaluationSource": ev["source"],
            "trigger": trigger,
            "changedFlag": changed_flag,
            "serverTimestamp": server_timestamp.unwrap_or_else(now_ms),
            "flags": ev["flags"],
        })
        .to_string()
    }

    /// Pushes a `flag_update` to every SSE subscriber. Returns the client count.
    pub fn broadcast(&self, trigger: &str, changed_flag: Option<String>, server_timestamp: Option<u64>) -> usize {
        self.events.send(self.frame(trigger, changed_flag, server_timestamp)).unwrap_or(0)
    }
}

/// Verifies Flagsmith's `X-Flagsmith-Signature` (hex HMAC-SHA256) if a secret is set.
pub fn signature_valid(body: &[u8], received: Option<&str>) -> bool {
    let secret = config("FLAGSMITH_WEBHOOK_SECRET", "");
    if secret.is_empty() {
        return true;
    }
    let (Some(received), Ok(mut mac)) = (received, Hmac::<Sha256>::new_from_slice(secret.as_bytes())) else {
        return false;
    };
    mac.update(body);
    hex::decode(received).map(|sig| mac.verify_slice(&sig).is_ok()).unwrap_or(false)
}

/// Flag name from a Flagsmith FLAG_UPDATED / FLAG_DELETED webhook payload.
pub fn changed_flag_name(body: &[u8]) -> Option<String> {
    let payload: Value = serde_json::from_slice(body).ok()?;
    ["new_state", "previous_state"]
        .iter()
        .find_map(|state| payload["data"][state]["feature"]["name"].as_str().map(str::to_string))
}
