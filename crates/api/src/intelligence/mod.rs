//! Session understanding pipeline.
//!
//! Layer 1 — Trace extraction: raw rrweb+custom events → compact SessionTrace.
//! Strips DOM noise, filters self-traffic + static assets, redacts PII.
//! Output is small enough (~3-5KB for a 10-min session) to feed a feature
//! extractor, rule classifier, or small LLM without re-downloading R2 chunks.

pub mod chat;
pub mod classify;
pub mod discovery;
pub mod features;
pub mod llm;
pub mod pages;
pub mod persist;
pub mod pipeline;
pub mod redact;
pub mod report;
pub mod trace;
pub mod worker;

pub use chat::{handle_chat, ChatContext, ChatMessage, ChatRequest, ChatResponseBody};
pub use classify::{
    classify, IntentConfig, IntentKind, IntentRule, JourneyStage, Outcome, SessionUnderstanding,
};
pub use features::{extract_features, SessionFeatures};
pub use llm::LlmBackend;
pub use pipeline::run_for_session;
pub use trace::{extract_trace, SessionTrace, StepKind, TraceConfig, TraceMeta, TraceStats, TraceStep};
