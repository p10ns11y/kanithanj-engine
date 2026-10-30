//! Submit command, with no view. `Command::Submit` exists only with a signed approval id.
use crate::manifest;

/// Proof that a signed manifest approves this pack. Only constructible here.
///
/// ```compile_fail
/// let _id = kanithanj_autoapply::command::SignedApprovalId {
///     pack_id: String::new(),
///     pack_sha256: String::new(),
/// };
/// ```
#[derive(Debug)]
pub struct SignedApprovalId {
    pack_id: String,
    pack_sha256: String,
}

impl SignedApprovalId {
    /// Validate at the manifest boundary (`approved_entry`), then trust the id.
    pub fn from_manifest(m: &manifest::Manifest, key: &[u8], pack_id: &str) -> Result<Self, String> {
        let entry = manifest::approved_entry(m, key, pack_id)?;
        Ok(Self { pack_id: entry.pack_id.clone(), pack_sha256: entry.pack_sha256.clone() })
    }

    pub fn pack_id(&self) -> &str {
        &self.pack_id
    }

    pub fn pack_sha256(&self) -> &str {
        &self.pack_sha256
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntryPoint {
    ApplyCli,
    AppApi,
    AppMcp,
    AppAcp,
    AppCcm,
    AppVoice,
    AppCli,
    Filler,
}

pub const ENTRY_POINTS: &[EntryPoint] = &[
    EntryPoint::ApplyCli,
    EntryPoint::AppApi,
    EntryPoint::AppMcp,
    EntryPoint::AppAcp,
    EntryPoint::AppCcm,
    EntryPoint::AppVoice,
    EntryPoint::AppCli,
    EntryPoint::Filler,
];

#[derive(Debug)]
pub enum Command {
    Preview,
    Sign,
    Gate { live: bool },
    Record,
    Submit(SignedApprovalId),
}

/// Pure: an id is trusted once `from_manifest` built it. Only the apply CLI may submit.
pub fn submit_reachable(from: EntryPoint, approval: Option<&SignedApprovalId>) -> bool {
    match from {
        EntryPoint::ApplyCli => approval.is_some(),
        EntryPoint::AppApi
        | EntryPoint::AppMcp
        | EntryPoint::AppAcp
        | EntryPoint::AppCcm
        | EntryPoint::AppVoice
        | EntryPoint::AppCli
        | EntryPoint::Filler => false,
    }
}
