//! Public CV projection: keep only allowlisted fields from a private record.
//! Denied keys (phone, email, home path, street address, and their synonyms)
//! are stripped even when they sit under an allowlisted subtree. A custom
//! `--allowlist` cannot weaken the built-in denials. Paths and field names
//! only in errors; values are never printed.
use regex::Regex;
use serde_json::{Map, Value};
use std::path::Path;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

pub const DEFAULT_ALLOWLIST_JSON: &str = include_str!("../../../cv/public-allowlist.json");

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublicAllowlist {
    pub fields: Vec<String>,
    pub always_denied: Vec<String>,
}

/// Normalised key names that are always denied, whatever a custom allowlist says.
/// Keep this as alphanumeric lowercase; `normalize_key` maps synonyms and lookalikes here.
fn builtin_denied_normalized() -> &'static [&'static str] {
    &[
        "phone",
        "phonehint",
        "phonenumber",
        "phoneno",
        "phonenr",
        "phonenum",
        "mobile",
        "mobilephone",
        "mobilenumber",
        "mobileno",
        "tel",
        "telephone",
        "telenumber",
        "cell",
        "cellphone",
        "cellnumber",
        "cellno",
        "email",
        "mail",
        "emailaddress",
        "mailaddress",
        "address",
        "street",
        "streetaddress",
        "homeaddress",
        "addr",
        "home",
        "homepath",
        "homedir",
        "homedirectory",
        "private",
        "privatenotes",
        "salary", // pre-push-allow: field name only, not a money claim
    ]
}

/// Canonical names always merged into `always_denied` so a custom file cannot drop them.
fn builtin_denied_names() -> &'static [&'static str] {
    &[
        "phone",
        "phone_hint",
        "phone_number",
        "mobile",
        "tel",
        "telephone",
        "cell",
        "email",
        "mail",
        "home_path",
        "homePath",
        "home",
        "street",
        "address",
        "private_notes",
        "private",
        "salary", // pre-push-allow: field name only, not a money claim
    ]
}

fn fold_lookalike(c: char) -> char {
    // Common Cyrillic and Greek letters that stand in for Latin in lookalike keys.
    match c {
        'а' | 'α' => 'a',
        'е' | 'ё' | 'ε' => 'e',
        'о' | 'ο' => 'o',
        'р' | 'ρ' => 'p',
        'с' => 'c',
        'х' | 'χ' => 'x',
        'у' | 'γ' => 'y',
        'і' | 'ї' | 'ι' => 'i',
        'ј' => 'j',
        'ѕ' => 's',
        'һ' => 'h',
        'κ' => 'k',
        'τ' => 't',
        'ν' => 'n',
        'υ' => 'u',
        other => other,
    }
}

fn is_format_char(c: char) -> bool {
    matches!(
        c as u32,
        0x00AD | 0x180E | 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x206F | 0xFEFF
    )
}

/// NFKC, strip format chars, fold lookalikes, case-fold, keep alphanumeric only.
pub fn normalize_key(k: &str) -> String {
    let stripped: String = k.chars().filter(|c| !is_format_char(*c)).collect();
    stripped.nfkc().flat_map(|c| c.to_lowercase()).map(fold_lookalike).filter(|c| c.is_alphanumeric()).collect()
}

fn path_has_glob(path: &str) -> bool {
    path.chars().any(|c| matches!(c, '*' | '?' | '[' | ']'))
}

fn is_builtin_denied_key(k: &str) -> bool {
    let n = normalize_key(k);
    !n.is_empty() && builtin_denied_normalized().contains(&n.as_str())
}

impl PublicAllowlist {
    pub fn from_json(v: &Value) -> Result<Self, String> {
        let fields = v
            .get("fields")
            .and_then(Value::as_array)
            .ok_or("allowlist: fields array required")?
            .iter()
            .map(|x| x.as_str().map(str::to_string).ok_or("allowlist: fields must be strings"))
            .collect::<Result<Vec<_>, _>>()?;
        if fields.is_empty() {
            return Err("allowlist: fields must not be empty".into());
        }
        let always_denied = v
            .get("always_denied")
            .and_then(Value::as_array)
            .ok_or("allowlist: always_denied array required")?
            .iter()
            .map(|x| x.as_str().map(str::to_string).ok_or("allowlist: always_denied must be strings"))
            .collect::<Result<Vec<_>, _>>()?;
        let allow = Self { fields, always_denied }.with_builtin_denials();
        for path in &allow.fields {
            if path_has_glob(path) {
                return Err(format!("allowlist fields must be literal paths, not globs ({path})"));
            }
            for part in path.split('.') {
                if allow.denied_key(part) {
                    return Err(format!("allowlist fields must not include a denied key ({path})"));
                }
            }
        }
        Ok(allow)
    }

    fn with_builtin_denials(mut self) -> Self {
        for name in builtin_denied_names() {
            if !self.always_denied.iter().any(|d| normalize_key(d) == normalize_key(name)) {
                self.always_denied.push((*name).to_string());
            }
        }
        self
    }

    pub fn default_list() -> Self {
        let v: Value = serde_json::from_str(DEFAULT_ALLOWLIST_JSON).expect("bundled allowlist is valid JSON");
        Self::from_json(&v).expect("bundled allowlist is valid")
    }

    pub fn load(path: &Path) -> Result<Self, String> {
        let bytes = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
        let v: Value = serde_json::from_slice(&bytes).map_err(|e| format!("{}: not JSON: {e}", path.display()))?;
        Self::from_json(&v)
    }

    fn denied_key(&self, k: &str) -> bool {
        if is_builtin_denied_key(k) {
            return true;
        }
        let n = normalize_key(k);
        !n.is_empty() && self.always_denied.iter().any(|d| normalize_key(d) == n)
    }
}

fn at_path<'a>(v: &'a Value, path: &str) -> Option<&'a Value> {
    let mut cur = v;
    for part in path.split('.') {
        cur = cur.get(part)?;
    }
    Some(cur)
}

fn insert_path(root: &mut Value, path: &str, val: Value) {
    let mut parts = path.split('.').peekable();
    let mut cur = root;
    while let Some(part) = parts.next() {
        if parts.peek().is_none() {
            if let Value::Object(map) = cur {
                map.insert(part.to_string(), val);
            }
            return;
        }
        if !cur.is_object() {
            *cur = Value::Object(Map::new());
        }
        let map = cur.as_object_mut().expect("object");
        cur = map.entry(part.to_string()).or_insert_with(|| Value::Object(Map::new()));
    }
}

fn strip_denied(v: &Value, allow: &PublicAllowlist) -> Value {
    match v {
        Value::Object(m) => Value::Object(
            m.iter().filter(|(k, _)| !allow.denied_key(k)).map(|(k, x)| (k.clone(), strip_denied(x, allow))).collect(),
        ),
        Value::Array(a) => Value::Array(a.iter().map(|x| strip_denied(x, allow)).collect()),
        other => other.clone(),
    }
}

fn denied_at(v: &Value, allow: &PublicAllowlist, path: &str) -> Option<String> {
    match v {
        Value::Object(m) => m.iter().find_map(|(k, x)| {
            let here = if path.is_empty() { k.clone() } else { format!("{path}.{k}") };
            if allow.denied_key(k) {
                Some(here)
            } else {
                denied_at(x, allow, &here)
            }
        }),
        Value::Array(a) => a.iter().enumerate().find_map(|(i, x)| denied_at(x, allow, &format!("{path}[{i}]"))),
        _ => None,
    }
}

fn is_home_path_value(s: &str) -> bool {
    let t = s.trim();
    let unix = |prefix: &str| {
        t.starts_with(prefix)
            && t.as_bytes().get(prefix.len()).is_some_and(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'.')
    };
    unix("/Users/") || unix("/home/")
}

static YEAR_RANGE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b(?:19|20)\d{2}\s*[\u{2013}\u{2014}/-]\s*(?:19|20)\d{2}\b").unwrap());
static ISO_DATE_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(?:19|20)\d{2}-\d{2}(?:-\d{2})?\b").unwrap());
static DOT_DATE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b\d{1,2}[./]\d{1,2}[./](?:19|20)\d{2}\b").unwrap());
static BARE_YEAR_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(?:19|20)\d{2}\b").unwrap());
/// International (+) or trunk (0 / 00), then digits and separators. Aligned with verify.py G9.
/// The regex crate has no look-around, so this is a small scanner instead.
static EMAIL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}\b").unwrap());

fn scrub_safe_dates(s: &str) -> String {
    let s = YEAR_RANGE_RE.replace_all(s, " ");
    let s = ISO_DATE_RE.replace_all(&s, " ");
    let s = DOT_DATE_RE.replace_all(&s, " ");
    BARE_YEAR_RE.replace_all(&s, " ").into_owned()
}

fn phone_boundary_before(chars: &[char], i: usize) -> bool {
    if i == 0 {
        return true;
    }
    let prev = chars[i - 1];
    !prev.is_ascii_alphanumeric() && !matches!(prev, '/' | '.' | '+' | '-')
}

fn phone_boundary_after(chars: &[char], j: usize) -> bool {
    chars.get(j).is_none_or(|c| !c.is_ascii_alphanumeric() && *c != '/')
}

fn is_phone_body(c: char) -> bool {
    c.is_ascii_digit() || matches!(c, ' ' | '\u{a0}' | '\t' | '(' | ')' | '.' | '-' | '/')
}

fn is_phone_like_value(s: &str) -> bool {
    let scrubbed = scrub_safe_dates(s);
    let chars: Vec<char> = scrubbed.chars().collect();
    let n = chars.len();
    let mut i = 0;
    while i < n {
        let starts_plus = chars[i] == '+';
        let starts_trunk = chars[i] == '0' || (chars[i] == '(' && i + 1 < n && chars[i + 1] == '0');
        if (starts_plus || starts_trunk) && phone_boundary_before(&chars, i) {
            let mut j = i + 1;
            let mut last_digit = if starts_plus { None } else { Some(i) };
            if starts_plus && i + 1 < n && chars[i + 1].is_ascii_digit() {
                last_digit = None; // plus itself is not a digit
            }
            if chars[i].is_ascii_digit() {
                last_digit = Some(i);
            }
            while j < n && is_phone_body(chars[j]) {
                if chars[j].is_ascii_digit() {
                    last_digit = Some(j);
                }
                j += 1;
            }
            if let Some(end_digit) = last_digit {
                let end = end_digit + 1;
                if end > i + 1 && phone_boundary_after(&chars, end) {
                    let digits = chars[i..end].iter().copied().filter(char::is_ascii_digit).count();
                    let min = if starts_plus { 8 } else { 9 };
                    if digits >= min && digits <= 15 {
                        return true;
                    }
                }
            }
        }
        i += 1;
    }
    false
}

fn normalize_text_for_scan(s: &str) -> String {
    let stripped: String = s.chars().filter(|c| !is_format_char(*c)).collect();
    let nfkc: String = stripped.nfkc().collect();
    let mut out = String::new();
    let mut prev_space = false;
    for c in nfkc.chars() {
        if c.is_whitespace() {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            prev_space = false;
            out.push(c);
        }
    }
    out.trim().to_string()
}

fn hex_val(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        b'A'..=b'F' => Some(c - b'A' + 10),
        _ => None,
    }
}

fn percent_decode_once(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            if let (Some(h), Some(l)) = (b.get(i + 1).and_then(|c| hex_val(*c)), b.get(i + 2).and_then(|c| hex_val(*c)))
            {
                out.push((h << 4) | l);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn percent_decode(s: &str) -> String {
    let mut cur = s.to_string();
    for _ in 0..3 {
        let next = percent_decode_once(&cur);
        if next == cur {
            break;
        }
        cur = next;
    }
    cur
}

static AT_BRACKET_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\s*(?:\[at\]|\(at\)|\{at\})\s*").unwrap());
static DOT_BRACKET_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\s*(?:\[dot\]|\(dot\)|\{dot\})\s*").unwrap());
static AT_WORD_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\s+at\s+").unwrap());
static DOT_WORD_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\s+dot\s+").unwrap());
static BARE_AT_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)(^|[^A-Za-z0-9._%+\-])([A-Za-z0-9._%+\-]{1,64})\s+at\s+").unwrap());

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EmailScan {
    Leak,
    WordFormPossible,
    Clean,
}

fn reveal_bracketed_obfuscation(s: &str) -> String {
    let s = AT_BRACKET_RE.replace_all(s, "@");
    DOT_BRACKET_RE.replace_all(&s, ".").into_owned()
}

fn reveal_word_obfuscation(s: &str) -> String {
    let s = AT_WORD_RE.replace_all(s, "@");
    DOT_WORD_RE.replace_all(&s, ".").into_owned()
}

fn is_segment_break(c: char) -> bool {
    if matches!(c, '.' | '_' | '+' | '%' | '-' | '@') {
        return false;
    }
    c.is_ascii_punctuation() || matches!(c, '—' | '–')
}

fn local_part_distinctive(local: &str) -> bool {
    local.chars().any(|c| matches!(c, '.' | '_' | '+') || c.is_ascii_digit())
}

fn only_token_in_segment(prefix: &str) -> bool {
    let start =
        prefix.char_indices().rev().find(|(_, c)| is_segment_break(*c)).map(|(i, c)| i + c.len_utf8()).unwrap_or(0);
    prefix[start..].trim().is_empty()
}

fn is_dns_label(s: &str) -> bool {
    let b = s.as_bytes();
    if b.is_empty() || b.len() > 63 || !b[0].is_ascii_alphanumeric() || !b[b.len() - 1].is_ascii_alphanumeric() {
        return false;
    }
    s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn is_letter_tld(s: &str) -> bool {
    let n = s.len();
    (2..=24).contains(&n) && s.chars().all(|c| c.is_ascii_alphabetic())
}

/// Parse labels joined by a real `.` or the word `dot`. Returns the rest after the TLD.
fn split_word_or_dot_domain(s: &str) -> Option<(&str, &str)> {
    let bytes = s.as_bytes();
    let mut i = 0;
    let mut labels: Vec<&str> = Vec::new();
    while i < bytes.len() {
        let start = i;
        while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'-') {
            i += 1;
        }
        if i == start {
            break;
        }
        labels.push(&s[start..i]);
        if i < bytes.len() && bytes[i] == b'.' {
            i += 1;
            continue;
        }
        let rest = &s[i..];
        if let Some(m) = DOT_WORD_RE.find(rest) {
            if m.start() == 0 {
                i += m.end();
                continue;
            }
        }
        break;
    }
    if labels.len() < 2 || !labels.iter().all(|l| is_dns_label(l)) || !is_letter_tld(labels.last()?) {
        return None;
    }
    Some((&s[..i], &s[i..]))
}

fn domain_followed_by_word(rest: &str) -> bool {
    let rest = rest.trim_start();
    if rest.is_empty() {
        return false;
    }
    let c = rest.chars().next().expect("non-empty");
    !is_segment_break(c) && (c.is_alphanumeric() || c == '_')
}

fn bare_word_email_scan(s: &str) -> EmailScan {
    let mut warn = false;
    for caps in BARE_AT_RE.captures_iter(s) {
        let local = caps.get(2).expect("local").as_str();
        let local_start = caps.get(2).expect("local").start();
        let prefix = &s[..local_start];
        let after_at = &s[caps.get(0).expect("match").end()..];
        let Some((_domain, rest)) = split_word_or_dot_domain(after_at) else {
            continue;
        };
        let standalone_local = only_token_in_segment(prefix);
        let local_ok = local_part_distinctive(local) || standalone_local;
        if local_ok && !domain_followed_by_word(rest) {
            return EmailScan::Leak;
        }
        warn = true;
    }
    if warn {
        EmailScan::WordFormPossible
    } else {
        EmailScan::Clean
    }
}

fn scan_email_value(s: &str) -> EmailScan {
    let normalized = normalize_text_for_scan(s);
    let decoded = percent_decode(&normalized);
    if EMAIL_RE.is_match(&normalized) || EMAIL_RE.is_match(&decoded) {
        return EmailScan::Leak;
    }
    let bracketed = reveal_bracketed_obfuscation(&decoded);
    if bracketed != decoded {
        let revealed = reveal_word_obfuscation(&bracketed);
        if EMAIL_RE.is_match(&bracketed) || EMAIL_RE.is_match(&revealed) {
            return EmailScan::Leak;
        }
    }
    bare_word_email_scan(&decoded)
}

fn is_email_value(s: &str) -> bool {
    match scan_email_value(s) {
        EmailScan::Leak => true,
        EmailScan::WordFormPossible => {
            eprintln!("check-public: word-form email possible");
            false
        }
        EmailScan::Clean => false,
    }
}

fn is_leap_year(y: u32) -> bool {
    y.is_multiple_of(4) && (!y.is_multiple_of(100) || y.is_multiple_of(400))
}

fn days_in_month(y: u32, m: u32) -> Option<u32> {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => Some(31),
        4 | 6 | 9 | 11 => Some(30),
        2 => Some(if is_leap_year(y) { 29 } else { 28 }),
        _ => None,
    }
}

fn is_plausible_date_digits(d: &str) -> bool {
    let year_ok = |y: u32| (1900..=2099).contains(&y);
    if d.len() == 8 {
        if let (Ok(y), Ok(m), Ok(day)) = (d[0..4].parse::<u32>(), d[4..6].parse::<u32>(), d[6..8].parse::<u32>()) {
            return year_ok(y) && days_in_month(y, m).is_some_and(|max| (1..=max).contains(&day));
        }
    }
    if d.len() == 6 {
        if let (Ok(y), Ok(m)) = (d[0..4].parse::<u32>(), d[4..6].parse::<u32>()) {
            return year_ok(y) && (1..=12).contains(&m);
        }
    }
    false
}

fn phone_digits_from_number(n: &serde_json::Number) -> Option<String> {
    if let Some(i) = n.as_u64() {
        return Some(i.to_string());
    }
    if let Some(i) = n.as_i64() {
        return Some(i.unsigned_abs().to_string());
    }
    let f = n.as_f64()?;
    if !f.is_finite() {
        return None;
    }
    let a = f.abs();
    if a.fract() == 0.0 && (1e7..1e16).contains(&a) {
        return Some(format!("{a:.0}"));
    }
    None
}

fn is_phone_like_number(n: &serde_json::Number) -> bool {
    let Some(d) = phone_digits_from_number(n) else {
        return false;
    };
    let len = d.len();
    (8..=15).contains(&len) && !is_plausible_date_digits(&d)
}

enum ValueLeak {
    Phone,
    Email,
    HomePath,
}

fn value_leak_in(s: &str) -> Option<ValueLeak> {
    if is_home_path_value(s) {
        Some(ValueLeak::HomePath)
    } else if is_phone_like_value(s) {
        Some(ValueLeak::Phone)
    } else if is_email_value(s) {
        Some(ValueLeak::Email)
    } else {
        None
    }
}

fn leak_at(v: &Value, path: &str) -> Option<(String, ValueLeak)> {
    match v {
        Value::Object(m) => m.iter().find_map(|(k, x)| {
            let here = if path.is_empty() { k.clone() } else { format!("{path}.{k}") };
            leak_at(x, &here)
        }),
        Value::Array(a) => a.iter().enumerate().find_map(|(i, x)| leak_at(x, &format!("{path}[{i}]"))),
        Value::String(s) => value_leak_in(s).map(|kind| (path.to_string(), kind)),
        Value::Number(n) if is_phone_like_number(n) => Some((path.to_string(), ValueLeak::Phone)),
        _ => None,
    }
}

fn leak_err(at: &str, kind: ValueLeak) -> String {
    match kind {
        ValueLeak::Phone => format!("public projection would contain a phone-like value at {at}"),
        ValueLeak::Email => format!("public projection would contain an email value at {at}"),
        ValueLeak::HomePath => format!("public projection would contain a home path at {at}"),
    }
}

/// Keep only allowlisted fields, then strip any remaining denied keys and refuse leaked values.
pub fn project_public(cv: &Value, allow: &PublicAllowlist) -> Result<Value, String> {
    let mut out = Value::Object(Map::new());
    for path in &allow.fields {
        if let Some(val) = at_path(cv, path) {
            insert_path(&mut out, path, val.clone());
        }
    }
    let out = strip_denied(&out, allow);
    if let Some(at) = denied_at(&out, allow, "") {
        return Err(format!("public projection still has a denied field at {at}"));
    }
    if let Some((at, kind)) = leak_at(&out, "") {
        return Err(leak_err(&at, kind));
    }
    Ok(out)
}

/// Pretty JSON plus a trailing newline, same shape as `cv release` public.json.
pub fn encode_public(v: &Value) -> Result<Vec<u8>, String> {
    let mut b = serde_json::to_vec_pretty(v).map_err(|e| e.to_string())?;
    b.push(b'\n');
    Ok(b)
}

/// Exit 0 when `file` is a JSON object that equals the public projection of itself
/// (only allowlisted fields, no denied keys, no phone, email or home-path strings).
pub fn check_public(file: &Path, allow: &PublicAllowlist) -> Result<(), String> {
    let bytes = std::fs::read(file).map_err(|e| format!("{}: {e}", file.display()))?;
    let v: Value = serde_json::from_slice(&bytes).map_err(|e| format!("{}: not JSON: {e}", file.display()))?;
    let projected = project_public(&v, allow)?;
    if v != projected {
        return Err(format!("{}: contains fields that are not on the public allowlist", file.display()));
    }
    Ok(())
}

pub fn cmd_project(source: &Path, out: &Path, allowlist: Option<&Path>) -> Result<String, String> {
    let allow = match allowlist {
        Some(p) => PublicAllowlist::load(p)?,
        None => PublicAllowlist::default_list(),
    };
    let bytes = std::fs::read(source).map_err(|e| format!("{}: {e}", source.display()))?;
    let cv = crate::cv_release::parse_cv(&bytes)?;
    let public = project_public(&cv, &allow)?;
    let encoded = encode_public(&public)?;
    if let Some(parent) = out.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
        }
    }
    std::fs::write(out, encoded).map_err(|e| format!("{}: {e}", out.display()))?;
    Ok(format!("wrote {}\n", out.display()))
}

pub fn cmd_check_public(file: &Path, allowlist: Option<&Path>) -> Result<String, String> {
    let allow = match allowlist {
        Some(p) => PublicAllowlist::load(p)?,
        None => PublicAllowlist::default_list(),
    };
    check_public(file, &allow)?;
    Ok(format!("public ok: {}\n", file.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn private_record() -> Value {
        json!({
            "schema": 1,
            "source": "/tmp/fixture-cv/private.json",
            "person": {
                "name": "Alex Example",
                "headline": "Engineer",
                "location": "Example City",
                "citizenship": "Exampleland",
                "email": "alex@example.com",
                "phone": "+1 555 0199",
                "home_path": "/tmp/fixture-cv/private.json",
                "private_notes": "do not publish",
                "links": [{"label": "site", "url": "https://example.com", "kind": "site"}]
            },
            "summary": { "default": "Builds things." },
            "skills": [{"group": "Lang", "items": ["Rust"]}],
            "experience": [{
                "id": "exp.a",
                "title": "Engineer",
                "org": "Example Co",
                "from": "2021-10",
                "to": "2022-12",
                "contact": { "phone": "+1 555 0199" }
            }],
            "education": [{"degree": "BSc", "institution": "Example University"}],
            "publications": [],
            "secret_flag": true
        })
    }

    fn write_json(dir: &Path, name: &str, v: &Value) -> std::path::PathBuf {
        let p = dir.join(name);
        std::fs::write(&p, serde_json::to_vec_pretty(v).unwrap()).unwrap();
        p
    }

    fn custom_allowlist(dir: &Path, fields: &[&str], always_denied: &[&str]) -> std::path::PathBuf {
        write_json(
            dir,
            "allowlist.json",
            &json!({
                "fields": fields,
                "always_denied": always_denied,
            }),
        )
    }

    #[test]
    fn bundled_allowlist_parses_and_excludes_phone_and_email() {
        let a = PublicAllowlist::default_list();
        assert!(a.fields.iter().any(|f| f == "person.name"));
        assert!(!a.fields.iter().any(|f| f.contains("email")));
        assert!(!a.fields.iter().any(|f| f.contains("phone")));
        assert!(a.always_denied.iter().any(|f| f == "phone"));
        assert!(a.always_denied.iter().any(|f| f == "email"));
        assert!(!a.fields.iter().any(|f| f == "source"));
    }

    #[test]
    fn projection_keeps_allowlisted_fields_and_drops_the_rest() {
        let p = project_public(&private_record(), &PublicAllowlist::default_list()).unwrap();
        let s = serde_json::to_string(&p).unwrap();
        assert_eq!(p["person"]["name"], "Alex Example");
        assert!(p["person"].get("email").is_none());
        assert_eq!(p["experience"][0]["org"], "Example Co");
        assert!(p["person"].get("phone").is_none());
        assert!(p["person"].get("home_path").is_none());
        assert!(p["person"].get("private_notes").is_none());
        assert!(p.get("secret_flag").is_none());
        assert!(p.get("source").is_none());
        assert!(!s.contains("phone"));
        assert!(!s.contains("555"));
        assert!(!s.contains("do not publish"));
        assert!(!s.contains("secret_flag"));
        assert!(!s.contains("alex@example.com"));
    }

    #[test]
    fn projection_refuses_a_home_path_under_an_allowlisted_field() {
        let mut v = private_record();
        v["person"]["location"] = json!(format!("/{}/fixture/cv", "Users"));
        let e = project_public(&v, &PublicAllowlist::default_list()).unwrap_err();
        assert!(e.contains("home path"), "{e}");
        assert!(!e.contains("someone"), "must not print the path value");
        assert!(!e.contains("fixture/cv"), "must not print the path value");
    }

    #[test]
    fn check_public_accepts_a_projection_and_rejects_extra_fields() {
        let allow = PublicAllowlist::default_list();
        let public = project_public(&private_record(), &allow).unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let ok = tmp.path().join("public.json");
        std::fs::write(&ok, encode_public(&public).unwrap()).unwrap();
        check_public(&ok, &allow).unwrap();
        let bad = tmp.path().join("extra.json");
        std::fs::write(&bad, encode_public(&private_record()).unwrap()).unwrap();
        assert!(check_public(&bad, &allow).is_err());
    }

    #[test]
    fn cmd_project_writes_only_the_public_file() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("private.json");
        std::fs::write(&src, serde_json::to_vec_pretty(&private_record()).unwrap()).unwrap();
        let out = tmp.path().join("out/public.json");
        let msg = cmd_project(&src, &out, None).unwrap();
        assert!(msg.contains("public.json"));
        let written: Value = serde_json::from_slice(&std::fs::read(&out).unwrap()).unwrap();
        assert_eq!(written, project_public(&private_record(), &PublicAllowlist::default_list()).unwrap());
        check_public(&out, &PublicAllowlist::default_list()).unwrap();
    }

    fn assert_check_rejects(v: &Value, allow: &PublicAllowlist, needle: &str) {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("public.json");
        std::fs::write(&p, serde_json::to_vec_pretty(v).unwrap()).unwrap();
        let e = check_public(&p, allow).unwrap_err();
        assert!(e.to_lowercase().contains(needle), "{e}");
        assert!(!e.contains("555"), "must not print a value");
        assert!(!e.contains('@') || !e.contains("example.com"), "must not print an email value");
    }

    #[test]
    fn custom_allowlist_cannot_allow_builtin_private_fields() {
        let tmp = tempfile::tempdir().unwrap();
        // Empty always_denied, and an attempt to allow person.phone / person.email / street.
        for fields in [
            vec!["person.name", "person.phone"],
            vec!["person.name", "person.email"],
            vec!["person.name", "person.street"],
            vec!["person.name", "person.address"],
            vec!["person.name", "person.home_path"],
        ] {
            let e = PublicAllowlist::from_json(&json!({
                "fields": fields,
                "always_denied": [],
            }))
            .unwrap_err();
            assert!(e.contains("denied key"), "{fields:?}: {e}");
        }
        // Even if load were bypassed, check-public must still deny a phone key.
        let allow = PublicAllowlist { fields: vec!["person".into()], always_denied: vec![] }.with_builtin_denials();
        let mut v = json!({"person": {"name": "Alex Example", "phone": "+1 555 0100"}});
        // project strips phone; a file that still has it is not public.
        assert!(allow.denied_key("phone"));
        assert!(allow.denied_key("email"));
        let projected = project_public(&v, &allow).unwrap();
        assert!(projected["person"].get("phone").is_none());
        let file = write_json(tmp.path(), "leaked.json", &v);
        assert!(check_public(&file, &allow).is_err());
        v["person"]["phone"] = json!(null);
        v["person"]["email"] = json!("alex@example.com");
        let file = write_json(tmp.path(), "email.json", &v);
        assert!(check_public(&file, &allow).is_err());
    }

    #[test]
    fn check_public_denies_synonym_keys_at_any_depth() {
        let allow = PublicAllowlist::default_list();
        let synonyms = [
            "mobile",
            "tel",
            "telephone",
            "cell",
            "phone_number",
            "e-mail",
            "mail",
            "address",
            "home",
            "TEL",
            "Telephone",
            "Mobile",
        ];
        for key in synonyms {
            let mut v = project_public(&private_record(), &allow).unwrap();
            v["experience"][0][key] = json!("hidden");
            assert_check_rejects(&v, &allow, "not on the public allowlist");
        }
    }

    #[test]
    fn check_public_denies_lookalike_and_nested_keys() {
        let allow = PublicAllowlist::default_list();
        let mut v = project_public(&private_record(), &allow).unwrap();
        // Cyrillic o in "phone"
        let lookalike = format!("ph{}ne", '\u{043E}');
        v["experience"][0][&lookalike] = json!("hidden");
        assert_check_rejects(&v, &allow, "not on the public allowlist");

        let mut v = project_public(&private_record(), &allow).unwrap();
        // Zero-width space between letters
        let zwsp = format!("ph{}one", '\u{200B}');
        v["experience"][0][&zwsp] = json!("hidden");
        assert_check_rejects(&v, &allow, "not on the public allowlist");

        let mut v = project_public(&private_record(), &allow).unwrap();
        v["experience"][0]["meta"] = json!({"office": {"telephone": "hidden"}});
        assert_check_rejects(&v, &allow, "not on the public allowlist");
    }

    #[test]
    fn custom_allowlist_still_denies_nested_synonyms_when_always_denied_is_empty() {
        let tmp = tempfile::tempdir().unwrap();
        let path = custom_allowlist(tmp.path(), &["schema", "person.name", "experience"], &[]);
        let allow = PublicAllowlist::load(&path).unwrap();
        let mut v = json!({
            "schema": 1,
            "person": {"name": "Alex Example"},
            "experience": [{"title": "Engineer", "mobile": "hidden"}]
        });
        assert_check_rejects(&v, &allow, "not on the public allowlist");
        v["experience"][0] = json!({"title": "Engineer"});
        let file = write_json(tmp.path(), "ok.json", &v);
        check_public(&file, &allow).unwrap();
    }

    #[test]
    fn check_public_scans_allowlisted_string_values() {
        let allow = PublicAllowlist::default_list();
        let base = project_public(&private_record(), &allow).unwrap();

        let mut v = base.clone();
        v["person"]["location"] = json!("+1 555 0100 Example City");
        assert_check_rejects(&v, &allow, "phone-like");

        let mut v = base.clone();
        v["person"]["location"] = json!("+1-555-0100 Example City");
        assert_check_rejects(&v, &allow, "phone-like");

        let mut v = base.clone();
        v["person"]["location"] = json!("+1.555.0100 Example City");
        assert_check_rejects(&v, &allow, "phone-like");

        let se = format!("+{} 70 000 00 00 Example City", "46");
        let mut v = base.clone();
        v["person"]["location"] = json!(se);
        assert_check_rejects(&v, &allow, "phone-like");

        let se_trunk = format!("0{}-000 00 00 Example City", "70");
        let mut v = base.clone();
        v["person"]["location"] = json!(se_trunk);
        assert_check_rejects(&v, &allow, "phone-like");

        let se_dots = format!("0{}.{}.{}.{}", "70", "000", "00", "00");
        let mut v = base.clone();
        v["person"]["location"] = json!(format!("{se_dots} Example City"));
        assert_check_rejects(&v, &allow, "phone-like");

        let mut v = base.clone();
        v["person"]["location"] = json!("Example City alex@example.com");
        assert_check_rejects(&v, &allow, "email");

        let mut v = base.clone();
        v["experience"][0]["org"] = json!(format!("/{}/fixture/cv", "Users"));
        assert_check_rejects(&v, &allow, "home path");
    }

    #[test]
    fn check_public_allows_years_and_date_ranges() {
        let allow = PublicAllowlist::default_list();
        let mut v = project_public(&private_record(), &allow).unwrap();
        v["person"]["location"] = json!("Example City, 2019-2024");
        v["experience"][0]["from"] = json!("2021-10");
        v["experience"][0]["to"] = json!("2022-12");
        v["summary"] = json!({"default": "Built things in 2020 and 13.11.2020, then 2020-11-13."});
        let tmp = tempfile::tempdir().unwrap();
        let p = write_json(tmp.path(), "dates.json", &v);
        check_public(&p, &allow).unwrap();
    }

    #[test]
    fn check_public_detects_obfuscated_emails_in_allowlisted_strings() {
        let allow = PublicAllowlist::default_list();
        let base = project_public(&private_record(), &allow).unwrap();

        let mut v = base.clone();
        v["person"]["location"] = json!("Example City alex%40example.com");
        assert_check_rejects(&v, &allow, "email");

        let mut v = base.clone();
        v["person"]["location"] = json!(format!("Example City alex{}example.com", '\u{FF20}'));
        assert_check_rejects(&v, &allow, "email");

        let mut v = base.clone();
        v["person"]["location"] = json!("Example City alex[at]example[dot]com");
        assert_check_rejects(&v, &allow, "email");

        let mut v = base.clone();
        v["person"]["location"] = json!("alex [at] example [dot] com");
        assert_check_rejects(&v, &allow, "email");

        let mut v = base.clone();
        v["person"]["location"] = json!("alex.example at example dot com");
        assert_check_rejects(&v, &allow, "email");

        let mut v = base.clone();
        v["person"]["location"] = json!("reach me: alex at example dot com");
        assert_check_rejects(&v, &allow, "email");

        // A preposition "at" in ordinary prose is not an email.
        let mut v = base.clone();
        v["person"]["location"] = json!("Worked at Example Co, 2019-2024");
        let tmp = tempfile::tempdir().unwrap();
        let p = write_json(tmp.path(), "prose.json", &v);
        check_public(&p, &allow).unwrap();
        assert_eq!(scan_email_value("Worked at Example Co, 2019-2024"), EmailScan::Clean);
        assert_eq!(scan_email_value("Data at Scale"), EmailScan::Clean);

        let mut v = base.clone();
        v["person"]["location"] = json!("worked at Acme dot com startup");
        let tmp = tempfile::tempdir().unwrap();
        let p = write_json(tmp.path(), "prose-dot.json", &v);
        check_public(&p, &allow).unwrap();
        assert_eq!(scan_email_value("worked at Acme dot com startup"), EmailScan::WordFormPossible);

        let mut v = base.clone();
        v["person"]["location"] = json!("Data at Scale");
        let tmp = tempfile::tempdir().unwrap();
        let p = write_json(tmp.path(), "prose-scale.json", &v);
        check_public(&p, &allow).unwrap();
    }

    #[test]
    fn check_public_scans_numeric_scalars_for_phone_shapes() {
        let allow = PublicAllowlist::default_list();
        let base = project_public(&private_record(), &allow).unwrap();

        let mut v = base.clone();
        v["person"]["headline"] = json!(15550100999u64);
        assert_check_rejects(&v, &allow, "phone-like");

        let mut v = base.clone();
        v["person"]["headline"] = json!(15550100999.0);
        assert_check_rejects(&v, &allow, "phone-like");

        let mut v = base.clone();
        v["experience"][0]["from"] = json!(202110);
        v["experience"][0]["to"] = json!(202212);
        v["person"]["headline"] = json!(20201113);
        let tmp = tempfile::tempdir().unwrap();
        let p = write_json(tmp.path(), "dates-as-numbers.json", &v);
        check_public(&p, &allow).unwrap();

        // Real calendar dates only: Feb 30 and Apr 31 are not dates, so they stay phone-shaped.
        let mut v = base.clone();
        v["person"]["headline"] = json!(20210230);
        assert_check_rejects(&v, &allow, "phone-like");
        let mut v = base.clone();
        v["person"]["headline"] = json!(20210431);
        assert_check_rejects(&v, &allow, "phone-like");
        let mut v = base.clone();
        v["person"]["headline"] = json!(20200229);
        let tmp = tempfile::tempdir().unwrap();
        let p = write_json(tmp.path(), "leap-day.json", &v);
        check_public(&p, &allow).unwrap();
    }

    #[test]
    fn allowlist_rejects_glob_characters_in_field_paths() {
        for path in ["person.*", "person.?", "person.[name]", "*"] {
            let e = PublicAllowlist::from_json(&json!({
                "fields": [path],
                "always_denied": [],
            }))
            .unwrap_err();
            assert!(e.contains("glob"), "{path}: {e}");
            assert!(e.contains(path), "{e}");
        }
    }

    #[test]
    fn synthetic_fixture_projects_and_passes_check_public() {
        let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../cv/fixtures/cv.synthetic.json");
        let v: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let allow = PublicAllowlist::default_list();
        let public = project_public(&v, &allow).unwrap();
        assert!(public["person"].get("email").is_none());
        let tmp = tempfile::tempdir().unwrap();
        let out = write_json(tmp.path(), "public.json", &public);
        // encode_public pretty-prints; rewrite so equality holds
        std::fs::write(&out, encode_public(&public).unwrap()).unwrap();
        check_public(&out, &allow).unwrap();
    }
}
