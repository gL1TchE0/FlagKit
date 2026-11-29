//! FlagKit Rust (Axum): MINIMAL ("Blank Canvas") mode.
//!
//!   GET  /api/health              Flagsmith connection status
//!   GET  /api/flags               flags (`demo_feature`) via server-side local evaluation
//!   GET  /api/flags/stream        SSE: tells the browser when flags change (lights the bulb live)
//!   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh the in-memory cache -> SSE
//!
//! start.sh copies this file to src/main.rs when you pick "Minimal".

mod flagkit;

use std::convert::Infallible;
use std::sync::Arc;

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

type Shared = State<Arc<FlagService>>;

/// The Flagsmith crate is blocking: run its calls off the async runtime.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    tokio::task::spawn_blocking(f).await.expect("blocking task panicked")
}

async fn health(State(flags): Shared) -> Json<Value> {
    Json(json!({ "status": "ok", "flagsmithConnected": flags.is_connected(), "cacheLoadedAt": flags.cache_loaded_at() }))
}

async fn get_flags(State(flags): Shared) -> Json<Value> {
    Json(blocking(move || flags.evaluate()).await)
}

async fn stream(State(flags): Shared) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let updates = BroadcastStream::new(flags.events.subscribe());
    let first = blocking(move || flags.frame("connect", None, None)).await;
    let initial = stream::once(async move { Ok(Event::default().event("flag_update").data(first)) });
    let rest = updates.filter_map(|msg| async move { msg.ok().map(|data| Ok(Event::default().event("flag_update").data(data))) });
    Sse::new(initial.chain(rest)).keep_alive(KeepAlive::default())
}

async fn webhook(State(flags): Shared, headers: HeaderMap, body: Bytes) -> (StatusCode, Json<Value>) {
    let received_at = now_ms();
    let signature = headers.get("x-flagsmith-signature").and_then(|v| v.to_str().ok());
    if !signature_valid(&body, signature) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "Invalid webhook signature" })));
    }
    let changed = changed_flag_name(&body);
    let refreshed = blocking(move || {
        let refreshed = flags.refresh();
        flags.broadcast("webhook", changed, Some(received_at));
        refreshed
    })
    .await;
    (StatusCode::OK, Json(json!({ "ok": true, "refreshed": refreshed })))
}

// Your routes go here, e.g. a handler that checks
// `flags.evaluate()["flags"]["demo_feature"]["enabled"]` before doing work.

#[tokio::main]
async fn main() {
    let flags = FlagService::new();
    flags.start();

    let origins: Vec<HeaderValue> = config("CORS_ORIGIN", "http://localhost:5173").split(',').filter_map(|o| o.trim().parse().ok()).collect();
    let cors = CorsLayer::new().allow_origin(origins).allow_methods(Any).allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/flags", get(get_flags))
        .route("/api/flags/stream", get(stream))
        .route("/api/flagsmith/webhook", post(webhook))
        .layer(cors)
        .with_state(flags);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:4000").await.expect("port 4000 in use");
    println!("[http] FlagKit Rust (minimal) listening on http://localhost:4000");
    axum::serve(listener, app).await.unwrap();
}
