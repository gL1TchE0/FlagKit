//! FlagKit Rust (Axum): FULL SHOWCASE mode.
//!
//!   GET  /api/health              Flagsmith + store status
//!   GET  /api/flags               server-side local evaluation snapshot
//!   GET  /api/flags/stream        SSE: pushes `flag_update` on every change
//!   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh cache -> SSE
//!   GET  /api/notes               list notes (in-memory store)
//!   POST /api/notes               guarded by `enable_notes_api`, validated by `max_note_length`
//!
//! start.sh copies this file to src/main.rs when you pick "Full Showcase".

mod flagkit;

use std::convert::Infallible;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::routing::{get, post};
use axum::{Json, Router};
use flagkit::{changed_flag_name, config, now_ms, signature_valid, FlagService};
use futures_util::stream::{self, Stream, StreamExt};
use serde_json::{json, Value};
use tokio_stream::wrappers::BroadcastStream;
use tower_http::cors::{Any, CorsLayer};

struct AppState {
    flags: Arc<FlagService>,
    notes: Mutex<Vec<Value>>,
    next_id: AtomicU64,
}
type Shared = State<Arc<AppState>>;
type ApiResult = (StatusCode, Json<Value>);

/// The Flagsmith crate is blocking: run its calls off the async runtime.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    tokio::task::spawn_blocking(f).await.expect("blocking task panicked")
}

/// Reusable route guard: 403 unless the flag is ON.
fn require_flag(flags: &Value, name: &str) -> Result<(), ApiResult> {
    if flags[name]["enabled"].as_bool() == Some(true) {
        Ok(())
    } else {
        Err((StatusCode::FORBIDDEN, Json(json!({ "error": "Feature disabled", "flag": name }))))
    }
}

async fn health(State(s): Shared) -> Json<Value> {
    Json(json!({
        "status": "ok",
        "flagsmithConnected": s.flags.is_connected(),
        "databaseConnected": true,
        "cacheLoadedAt": s.flags.cache_loaded_at(),
    }))
}

async fn get_flags(State(s): Shared) -> Json<Value> {
    let flags = s.flags.clone();
    Json(blocking(move || flags.evaluate()).await)
}

async fn stream(State(s): Shared) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let updates = BroadcastStream::new(s.flags.events.subscribe());
    let flags = s.flags.clone();
    let first = blocking(move || flags.frame("connect", None, None)).await;
    let initial = stream::once(async move { Ok(Event::default().event("flag_update").data(first)) });
    let rest = updates.filter_map(|msg| async move { msg.ok().map(|data| Ok(Event::default().event("flag_update").data(data))) });
    Sse::new(initial.chain(rest)).keep_alive(KeepAlive::default())
}

async fn webhook(State(s): Shared, headers: HeaderMap, body: Bytes) -> ApiResult {
    let received_at = now_ms();
    let signature = headers.get("x-flagsmith-signature").and_then(|v| v.to_str().ok());
    if !signature_valid(&body, signature) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "Invalid webhook signature" })));
    }
    let changed = changed_flag_name(&body);
    let (flags, name) = (s.flags.clone(), changed.clone());
    let (refreshed, clients) = blocking(move || {
        let refreshed = flags.refresh();
        (refreshed, flags.broadcast("webhook", name, Some(received_at)))
    })
    .await;
    println!("[webhook] {}: refreshed={refreshed}, pushed to {clients} client(s)", changed.as_deref().unwrap_or("?"));
    (StatusCode::OK, Json(json!({ "ok": true, "refreshed": refreshed, "changedFlag": changed, "clients": clients })))
}

async fn list_notes(State(s): Shared) -> Json<Value> {
    let notes = s.notes.lock().unwrap();
    Json(Value::Array(notes.iter().rev().cloned().collect()))
}

async fn create_note(State(s): Shared, Json(body): Json<Value>) -> ApiResult {
    let flags = s.flags.clone();
    let evaluated = blocking(move || flags.evaluate()).await;
    if let Err(denied) = require_flag(&evaluated["flags"], "enable_notes_api") {
        return denied;
    }
    let text = body["text"].as_str().unwrap_or("").trim().to_string();
    if text.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "text is required" })));
    }
    let max_length = evaluated["flags"]["max_note_length"]["value"].as_u64().unwrap_or(100) as usize;
    let length = text.chars().count();
    if length > max_length {
        let error = format!("Note is too long ({length}/{max_length})");
        return (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error, "flag": "max_note_length" })));
    }
    let note = json!({ "id": s.next_id.fetch_add(1, Ordering::Relaxed), "text": text, "createdAt": now_ms() });
    s.notes.lock().unwrap().push(note.clone());
    (StatusCode::CREATED, Json(note))
}

#[tokio::main]
async fn main() {
    let flags = FlagService::new();
    flags.start();
    let state = Arc::new(AppState { flags, notes: Mutex::new(Vec::new()), next_id: AtomicU64::new(1) });

    let origins: Vec<HeaderValue> = config("CORS_ORIGIN", "http://localhost:5173").split(',').filter_map(|o| o.trim().parse().ok()).collect();
    let cors = CorsLayer::new().allow_origin(origins).allow_methods(Any).allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/flags", get(get_flags))
        .route("/api/flags/stream", get(stream))
        .route("/api/flagsmith/webhook", post(webhook))
        .route("/api/notes", get(list_notes).post(create_note))
        .layer(cors)
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:4000").await.expect("port 4000 in use");
    println!("[http] FlagKit Rust (showcase) listening on http://localhost:4000");
    axum::serve(listener, app).await.unwrap();
}
