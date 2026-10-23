#!/usr/bin/env python3
"""Add `manifests` to a GitHub repos JSON (gh api users/<name>/repos), so the core's import-github reads more than
the primary language: package.json, Cargo.toml, pyproject.toml, requirements.txt, go.mod, ... and workflow file names.

    scripts/github-manifests.py IN_REPOS.json OUT_REPOS.json [--owner NAME]

Read-only against GitHub (gh api GET). Forks, archived and private repos are skipped, like the importer. Output stays
local (it is personal data when run on a real account); nothing here is committed. Topics already come with the
repos API response.
"""
import base64, json, subprocess, sys

FILES = {"package.json", "Cargo.toml", "pyproject.toml", "requirements.txt", "setup.py", "Pipfile", "go.mod", "Gemfile",
         "mix.exs", "build.gradle", "build.gradle.kts", "pom.xml", "Package.swift", "Dockerfile", "docker-compose.yml",
         "compose.yaml"}
MAX = 200_000


def gh(path):
    r = subprocess.run(["gh", "api", "-H", "Accept: application/vnd.github+json", path], capture_output=True, text=True)
    return json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else None


def manifests(full):
    out = {}
    root = gh(f"repos/{full}/contents/") or []
    if not isinstance(root, list):
        return out
    for e in root:
        if e.get("type") == "file" and e.get("name") in FILES and (e.get("size") or 0) <= MAX:
            f = gh(f"repos/{full}/contents/{e['name']}")
            if f and f.get("encoding") == "base64":
                out[e["name"]] = base64.b64decode(f["content"]).decode("utf-8", "replace")
        if e.get("type") == "dir" and e.get("name") == ".github":
            for w in gh(f"repos/{full}/contents/.github/workflows") or []:
                if isinstance(w, dict) and w.get("name", "").endswith((".yml", ".yaml")):
                    out[f".github/workflows/{w['name']}"] = ""
    return out


def main(a):
    if len(a) < 2:
        sys.exit(__doc__)
    repos = json.load(open(a[0]))
    n = 0
    for r in repos:
        if r.get("fork") or r.get("archived") or r.get("private"):
            continue
        full = r.get("full_name") or r["html_url"].split("github.com/")[1]
        r["manifests"] = manifests(full)
        n += bool(r["manifests"])
    json.dump(repos, open(a[1], "w"), indent=1)
    print(f"{n} repos with manifests -> {a[1]}")


if __name__ == "__main__":
    main(sys.argv[1:])
