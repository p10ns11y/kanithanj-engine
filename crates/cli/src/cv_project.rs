//! Public CV projection: keep only allowlisted fields from a private record.
//! Denied keys (phone, home paths, and the rest of the denylist) are stripped
//! even when they sit under an allowlisted subtree. Paths and field names only
//! in errors; values are never printed.
use serde_json::{Map, Value};
use std::path::Path;

pub const DEFAULT_ALLOWLIST_JSON: &str = include_str!("../../../cv/public-allowlist.json");

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublicAllowlist {
    pub fields: Vec<String>,
    pub always_denied: Vec<String>,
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
        Ok(Self { fields, always_denied }.with_builtin_denials())
    }

    /// Names the denylist must always include, even if a custom allowlist file omits them.
    fn with_builtin_denials(mut self) -> Self {
        let name = "salary"; // pre-push-allow: field name only, not a money claim
        if !self.always_denied.iter().any(|d| d.eq_ignore_ascii_case(name)) {
            self.always_denied.push(name.to_string());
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
        self.always_denied.iter().any(|d| k.eq_ignore_ascii_case(d))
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

fn home_path_at(v: &Value, path: &str) -> Option<String> {
    match v {
        Value::Object(m) => m.iter().find_map(|(k, x)| {
            let here = if path.is_empty() { k.clone() } else { format!("{path}.{k}") };
            home_path_at(x, &here)
        }),
        Value::Array(a) => a.iter().enumerate().find_map(|(i, x)| home_path_at(x, &format!("{path}[{i}]"))),
        Value::String(s) if is_home_path_value(s) => Some(path.to_string()),
        _ => None,
    }
}

/// Keep only allowlisted fields, then strip any remaining denied keys.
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
    if let Some(at) = home_path_at(&out, "") {
        return Err(format!("public projection would contain a home path at {at}"));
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
/// (only allowlisted fields, no denied keys, no home-path strings).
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
                "contact": { "phone": "+1 555 0199" }
            }],
            "education": [{"degree": "BSc", "institution": "Example University"}],
            "publications": [],
            "secret_flag": true
        })
    }

    #[test]
    fn bundled_allowlist_parses_and_includes_email_but_not_phone() {
        let a = PublicAllowlist::default_list();
        assert!(a.fields.iter().any(|f| f == "person.email"));
        assert!(a.always_denied.iter().any(|f| f == "phone"));
        assert!(!a.fields.iter().any(|f| f == "source"));
    }

    #[test]
    fn projection_keeps_allowlisted_fields_and_drops_the_rest() {
        let p = project_public(&private_record(), &PublicAllowlist::default_list()).unwrap();
        let s = serde_json::to_string(&p).unwrap();
        assert_eq!(p["person"]["name"], "Alex Example");
        assert_eq!(p["person"]["email"], "alex@example.com");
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
    }

    #[test]
    fn projection_refuses_a_home_path_under_an_allowlisted_field() {
        let mut v = private_record();
        v["person"]["location"] = json!(format!("/{}/fixture/cv", "Users"));
        let e = project_public(&v, &PublicAllowlist::default_list()).unwrap_err();
        assert!(e.contains("home path"), "{e}");
        assert!(!e.contains("someone"), "must not print the path value");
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
}
