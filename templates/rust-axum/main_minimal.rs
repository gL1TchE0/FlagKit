//! FlagKit Rust (Axum): MINIMAL ("Blank Canvas") mode.
//!
//!   GET  /api/health              Flagsmith connection status
//!   GET  /api/flags               `demo_feature` via server-side local evaluation
//!   POST /api/flagsmith/webhook   Flagsmith webhook -> refresh the in-memory cache
//!
//! start.sh copies this file to src/main.rs when you pick "Minimal".

mod flagkit;

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use flagkit::{signature_valid, FlagService};
use serde_json::{json, Value};

type Shared = State<Arc<FlagService>>;

async fn health(State(flags): Shared) -> Json<Value> {
    Json(json!({ "status": "ok", "flagsmithConnected": flags.is_connected(), "cacheLoadedAt": flags.cache_loaded_at() }))
}

async fn get_flags(State(flags): Shared) -> Json<Value> {
    // The Flagsmith crate is blocking: keep it off the async runtime.
    let evaluated = tokio::task::spawn_blocking(move || flags.evaluate()).await.unwrap();
    Json(json!({ "source": evaluated["source"], "demo_feature": evaluated["flags"]["demo_feature"]["enabled"] }))
}

async fn webhook(State(flags): Shared, headers: HeaderMap, body: Bytes) -> (StatusCode, Json<Value>) {
    let signature = headers.get("x-flagsmith-signature").and_then(|v| v.to_str().ok());
    if !signature_valid(&body, signature) {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "Invalid webhook signature" })));
    }
    let refreshed = tokio::task::spawn_blocking(move || flags.refresh()).await.unwrap();
    (StatusCode::OK, Json(json!({ "ok": true, "refreshed": refreshed })))
}

// Your routes go here, e.g. a handler that checks
// `flags.evaluate()["flags"]["demo_feature"]["enabled"]` before doing work.

#[tokio::main]
async fn main() {
    let flags = FlagService::new();
    flags.start();

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/flags", get(get_flags))
        .route("/api/flagsmith/webhook", post(webhook))
        .with_state(flags);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:4000").await.expect("port 4000 in use");
    println!("[http] FlagKit Rust (minimal) listening on http://localhost:4000");
    axum::serve(listener, app).await.unwrap();
}
