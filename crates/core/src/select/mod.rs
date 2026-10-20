//! Selection pipeline: ingest (sources -> postings), then score (gates, weighted factors, criteria %, trace).
pub mod ingest;
pub mod metrics;
pub mod score;
