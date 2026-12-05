//! sensor-relay — Agent PC de capture EMG/IMU (Rust).
//!
//! Contrôle local (SSE + WebSocket + API HTTP sur 127.0.0.1), relais vers la
//! plateforme (outbox SQLite → `POST /sessions/{id}/data/`), capteurs, et
//! client WebSocket vers le backend (`/ws/agent/`) pour les commandes de
//! cycle d'acquisition envoyées par la webapp.

pub mod adapters;
pub mod acquisition;
pub mod agent_ws;
pub mod ble;
pub mod api;
pub mod auth;
pub mod backend;
pub mod config;
pub mod core;
pub mod error;
pub mod events;
pub mod logging;
pub mod outbox;
pub mod paths;
pub mod pipeline;
pub mod prep;
pub mod types;
pub mod uploader;
