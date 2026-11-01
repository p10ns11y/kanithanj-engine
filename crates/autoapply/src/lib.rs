//! kanithanj-autoapply: local-only batch preview, signed approval manifest, rails and
//! ledger idempotency for the apply executor. Nothing here submits a form.
pub mod audit;
pub mod command;
pub mod confirm;
pub mod domainline;
pub mod gate;
pub mod ledger;
pub mod lock;
pub mod manifest;
pub mod pack;
pub mod preview;
pub mod rails;
