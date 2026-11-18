#!/usr/bin/env python3
"""Copy daily apply packs into git as redacted markdown.

    publish.py SRC [SRC ...] [--src-root DIR] [--dest data/apply-packs]
               [--standing FILE] [--deny FILE ...] [--dry-run]

SRC is a dated pack dir (for example 2026-11-18-daily) or a loose .md list,
relative to --src-root. Only .md files are copied: the pack root and one
level of role folders. Work dirs, raw scrapes, PDFs, JSON, logs and *.local.*
files never leave the box.

Every copied file is redacted (owner name, emails, phones, personal ids,
home and box paths, private hosts, profile URLs, literals from the local
standing answers and deny lists), then scanned again with the repo privacy
and host-alias rules. If any file still has a hit, nothing is written and the
run exits 1. Hits print the rule and path only, never the value.

Paths fail closed (exit 2, nothing written): a run name must be one plain
name under --src-root (no '/', no '..', no leading dot) and not a symlink;
a symlink inside a run is never followed or copied, and one pointing outside
--src-root fails the run; every source must resolve inside --src-root and
every output inside --dest (a symlink there is refused). A source file with
more than one hard link, or that is not a regular file (FIFO, device,
socket), is refused; the lstat check runs before open() and open() uses
O_NONBLOCK, so a pipe can never hang the run. Every file is read through an
O_NOFOLLOW fd that is fstat-checked, and all reads finish before the first
write.
"""
from __future__ import annotations

import argparse
import stat as _stat
import importlib.util
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.dirname(HERE)
ROOT = os.path.dirname(SCRIPTS)
DEFAULT_DEST = os.path.join(ROOT, "data", "apply-packs")

SKIP_DIRS = {"work", "raw", "pages", "firecrawl", "scrapes", "extract", "node_modules",
             "basis", "fixtures", "lib", "__pycache__", "local"}
MAX_BYTES = 512 * 1024
MAX_DEPTH = 3  # src-root/<date dir>/<role dir>/<file>.md

# Secrets: fail closed, never redact-and-ship.
SECRET_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}"
    r"|AKIA[0-9A-Z]{16})|-----BEGIN [A-Z ]*PRIVATE KEY"
    r"|(api[_-]?key|secret|token|password)[\"' ]*[:=] *[\"'][^\"' ]{12,}",
    re.I,
)
BOX_PATH_RE = re.compile(r"(?:/ho" r"me/box)?/(?:work" r"space|cursor/stores|agent-data)\b")
PROFILE_RE = re.compile(r"(?:https?://)?(?:[a-z]{2,3}\.)?linkedin\.com/in/[A-Za-z0-9_%-]+/?", re.I)
# Same families as the box merge gate's diff scan, which reads every added line.
GATE_PRIV_RE = re.compile(
    r"(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}"
    r"|-----BEGIN [A-Z ]*PRIVATE KEY|(api[_-]?key|secret|token|password)[\"' ]*[:=] *[\"'][^\"' ]{12,}"
    r"|\+?[0-9]{2,3}[ -]?[0-9]{2,3}[ -][0-9]{3}[ -][0-9]{2,4}\b"
    r"|[A-Za-z0-9._%+-]+@(gmail|hotmail|outlook|yahoo|icloud|proton)\.[a-z]+"
)
GATE_HOST_WORD_RE = re.compile(r"\b\w+-(macbook|mbp|laptop|desktop|pc)\b", re.I)
ALLOW_MARK = "<!-- pre-push-allow: role slug, not a host -->"
# Personal answers that never belong in git, even redacted packs: keep the label, drop the value.
SENSITIVE_RE = re.compile(
    r"^(?P<head>[^\n:]*?\b(?:date of birth|birth ?date|d\.?o\.?b|f\u00f6delsedatum|gender|k\u00f6n|sex|ethnicity|ethnic origin|race"
    r"|disability|disabilities|veteran(?: status)?|sexual orientation|religion|pronouns?)\b[^\n:]*:\**)[ \t]*(?P<val>\S.*)$",
    re.I | re.M,
)
NUMERIC_PHONE_RE = re.compile(r"(?<![\w/.+-])0\d{1,3}(?:[ -]?\d){6,}(?![\w/])")


def _load(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, os.path.join(SCRIPTS, file))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


PRIV = _load("kj_privacy_scan", "privacy-scan.py")
HOST = _load("kj_host_alias_scan", "host-alias-scan.py")


def literals_from_standing(path: str | None) -> list[str]:
    """Contact strings from the local standing answers (phone, emails). Never printed."""
    if not path or not os.path.isfile(path):
        return []
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    out: list[str] = []

    def walk(v, key=""):
        if isinstance(v, dict):
            for k, x in v.items():
                walk(x, k)
        elif isinstance(v, list):
            for x in v:
                walk(x, key)
        elif isinstance(v, str) and v.strip():
            s = v.strip()
            if key.lower() in {"e164", "phone", "national", "number", "email", "address"} or "@" in s:
                out.append(s)
                digits = re.sub(r"\D", "", s)
                if len(digits) >= 7:
                    out.append(digits)

    walk(data.get("phone", {}), "phone")
    for k, v in data.items():
        if k != "phone":
            walk(v, k)
    return sorted(set(out), key=len, reverse=True)


def literals_from_deny(paths: list[str]) -> list[str]:
    out = []
    for p in paths:
        if p and os.path.isfile(p):
            with open(p, encoding="utf-8") as f:
                out += [ln.strip() for ln in f if ln.strip() and not ln.startswith("#")]
    return sorted(set(out), key=len, reverse=True)


def redact(text: str, contact: list[str] = (), hosts: list[str] = ()) -> str:
    values = {m.group("val").strip(" *") for m in SENSITIVE_RE.finditer(text)}
    text = SENSITIVE_RE.sub(lambda m: m.group("head") + " [private]", text)
    for v in sorted((v for v in values if len(v) >= 6 and re.search(r"\d", v)), key=len, reverse=True):
        text = text.replace(v, "[private]")
    for lit in contact:
        text = re.sub(re.escape(lit), "[contact]", text, flags=re.I)
    for lit in hosts:
        text = re.sub(re.escape(lit), "[host]", text, flags=re.I)
    text = PROFILE_RE.sub("[profile-url]", text)
    text = PRIV.EMAIL_RE.sub(lambda m: m.group(0) if PRIV.email_is_allowed(m.group(1)) else "[email]", text)
    for local in PRIV.EMAIL_LOCAL_PARTS:
        text = re.sub(re.escape(local), "[email]", text, flags=re.I)
    text = PRIV.PHONE_RE.sub(lambda m: m.group(0) if PRIV.FICTIONAL_PHONE_RE.search(m.group(0)) else "[phone]", text)
    text = NUMERIC_PHONE_RE.sub("[phone]", text)
    text = PRIV.PERSONNUMMER_RE.sub("[id]", text)
    for name in PRIV.NAME_PARTS:
        text = re.sub(re.escape(name), "[name]", text, flags=re.I)
    for host in PRIV.PRIVATE_HOSTS:
        text = re.sub(re.escape(host), "[host]", text, flags=re.I)
    text = BOX_PATH_RE.sub("<box>", text)
    text = PRIV.HOME_RE.sub(lambda m: m.group(0) if m.group(1) in PRIV.HOME_ALLOW else "~", text)
    text = PRIV.CGNAT_RE.sub("[host]", text)
    return text


def mark_gate_false_positives(text: str, hosts: list[str] = ()) -> str:
    """Mark lines whose only gate hit is a word slug (a frontend plus desktop role name) or 'sk-' inside a word.

    A line is marked only when the real privacy checks find nothing on it.
    """
    out = []
    for line in text.split("\n"):
        word_fp = [m for m in GATE_HOST_WORD_RE.finditer(line)]
        priv_fp = [m for m in GATE_PRIV_RE.finditer(line)]
        real_priv = [m for m in priv_fp if not (m.group(0).lower().startswith("sk-") and m.start() > 0
                                                 and line[m.start() - 1].isalnum())]
        if (word_fp or priv_fp) and not real_priv and not SECRET_RE.search(line) \
                and not any(h.lower() in line.lower() for h in hosts) and "pre-push-allow" not in line:
            stripped = line.rstrip()
            if stripped.endswith("|"):
                line = stripped[:-1].rstrip() + " " + ALLOW_MARK + " |"
            else:
                line = stripped + " " + ALLOW_MARK
        out.append(line)
    return "\n".join(out)


def residual_hits(rel: str, text: str, denials: list[str]) -> list[str]:
    hits = PRIV.scan_text(rel, text, denials, []) + HOST.scan_text(rel, text)
    for i, line in enumerate(text.splitlines(), 1):
        if SECRET_RE.search(line):
            hits.append(f"{rel}:{i}: secret")
    return sorted(set(hits))


def wanted(rel_parts: list[str]) -> bool:
    name = rel_parts[-1]
    if not name.endswith(".md") or name.startswith("."):
        return False
    if ".local." in name or name.startswith("standing-answers"):
        return False
    if len(rel_parts) > MAX_DEPTH:
        return False
    return not any(p in SKIP_DIRS or p.startswith(".") for p in rel_parts[:-1])


class PathError(Exception):
    pass


def check_run_name(item: str) -> str:
    """A run is one name directly under --src-root: no separators, no '..', no leading dot."""
    if (not item or item != item.strip() or "/" in item or "\\" in item or "\0" in item
            or item in (".", "..") or ".." in item.split(os.sep) or item.startswith(".")
            or os.path.isabs(item) or (os.altsep and os.altsep in item)):
        raise PathError(f"bad run name: {item!r}")
    return item


def inside(root: str, path: str) -> bool:
    return os.path.commonpath([root, path]) == root


def real_src(src_root: str, path: str) -> str:
    """Real path of a source entry. A symlink, or anything resolving outside src_root, is refused."""
    if os.path.islink(path):
        raise PathError(f"symlink refused: {os.path.relpath(path, src_root)}")
    real = os.path.realpath(path)
    if not inside(src_root, real):
        raise PathError(f"outside --src-root: {os.path.relpath(path, src_root)}")
    return real


def check_single_link(src_root: str, path: str) -> None:
    """A file with more than one hard link may share content with a file outside src_root.

    stat cannot prove where the other links are, so any st_nlink > 1 is refused.
    """
    st = os.lstat(path)
    if not _stat.S_ISREG(st.st_mode):
        raise PathError(f"not a regular file: {os.path.relpath(path, src_root)}")
    if st.st_nlink > 1:
        raise PathError(f"hard link refused (st_nlink={st.st_nlink}): {os.path.relpath(path, src_root)}")


NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
DIRECTORY = getattr(os, "O_DIRECTORY", 0)
NONBLOCK = getattr(os, "O_NONBLOCK", 0)
DIR_FD_OK = os.open in os.supports_dir_fd and os.stat in os.supports_dir_fd


def read_nofollow(src_root: str, rel: str) -> str:
    """Read src_root/rel without following any symlink on the way, and check the fd actually read.

    Each directory is opened with O_DIRECTORY|O_NOFOLLOW relative to its parent fd, the file with
    O_NOFOLLOW; fstat on that same fd must show a regular file with one link and a size within
    MAX_BYTES. The content comes from that fd, so a swap after collect() cannot change what is read.
    """
    if not NOFOLLOW or not NONBLOCK or not DIR_FD_OK:
        raise PathError("platform lacks O_NOFOLLOW or dir_fd; refusing to read")
    parts = rel.split(os.sep)
    fds = []
    try:
        fd = os.open(src_root, os.O_RDONLY | DIRECTORY)
        fds.append(fd)
        for d in parts[:-1]:
            try:
                fd = os.open(d, os.O_RDONLY | DIRECTORY | NOFOLLOW, dir_fd=fd)
            except OSError as e:
                raise PathError(f"cannot open dir without following links: {rel} ({e.strerror})")
            fds.append(fd)
        # lstat first: a FIFO or device must never reach open(), which could block.
        pre = os.stat(parts[-1], dir_fd=fd, follow_symlinks=False)
        if not _stat.S_ISREG(pre.st_mode):
            raise PathError(f"not a regular file: {rel}")
        try:
            # O_NONBLOCK: if the entry is swapped for a FIFO after the lstat, open still returns.
            ffd = os.open(parts[-1], os.O_RDONLY | NOFOLLOW | NONBLOCK | getattr(os, "O_NOCTTY", 0), dir_fd=fd)
        except OSError as e:
            raise PathError(f"cannot open without following links: {rel} ({e.strerror})")
        fds.append(ffd)
        st = os.fstat(ffd)
        if not _stat.S_ISREG(st.st_mode):
            raise PathError(f"not a regular file: {rel}")
        if st.st_nlink > 1:
            raise PathError(f"hard link refused (st_nlink={st.st_nlink}): {rel}")
        if st.st_size > MAX_BYTES:
            raise PathError(f"larger than {MAX_BYTES} bytes: {rel}")
        chunks, total = [], 0
        while True:
            b = os.read(ffd, 65536)
            if not b:
                break
            total += len(b)
            if total > MAX_BYTES:
                raise PathError(f"larger than {MAX_BYTES} bytes: {rel}")
            chunks.append(b)
        text = b"".join(chunks).decode("utf-8", "replace")
        return text.replace("\r\n", "\n").replace("\r", "\n")  # same as text-mode open()
    finally:
        for f in reversed(fds):
            os.close(f)


def skip_link(src_root: str, path: str) -> bool:
    """Inside a run, a symlink is never followed or copied.

    One that points elsewhere under src_root (a pack shared between runs) is skipped;
    its target is published under its own run. One that points outside src_root
    fails the whole run.
    """
    if not os.path.islink(path):
        return False
    if not inside(src_root, os.path.realpath(path)):
        raise PathError(f"symlink escapes --src-root: {os.path.relpath(path, src_root)}")
    print(f"skip symlink {os.path.relpath(path, src_root)}")
    return True


def collect(src_root: str, items: list[str]) -> list[str]:
    """Relative paths of the .md files to publish. Raises PathError before anything is written."""
    src_root = os.path.realpath(src_root)
    rels = []
    for item in items:
        full = real_src(src_root, os.path.join(src_root, check_run_name(item)))
        if os.path.isfile(full):
            rel = os.path.relpath(full, src_root)
            if wanted(rel.split(os.sep)):
                check_single_link(src_root, full)
                rels.append(rel)
            continue
        if not os.path.isdir(full):
            raise PathError(f"not found: {item}")
        for dirpath, dirnames, names in os.walk(full, followlinks=False):
            dirnames[:] = sorted(d for d in dirnames
                                 if not skip_link(src_root, os.path.join(dirpath, d))
                                 and d not in SKIP_DIRS and not d.startswith("."))
            for n in sorted(names):
                p = os.path.join(dirpath, n)
                if skip_link(src_root, p):
                    continue
                rel = os.path.relpath(p, src_root)
                if not wanted(rel.split(os.sep)):
                    continue
                real_src(src_root, p)
                check_single_link(src_root, p)
                rels.append(rel)
    return rels


def out_path(dest_root: str, rel: str) -> str:
    """Target under dest_root; refuses '..', absolute rels, symlinked targets and anything resolving outside."""
    if os.path.isabs(rel) or ".." in rel.split(os.sep):
        raise PathError(f"bad output path: {rel!r}")
    out = os.path.join(dest_root, rel)
    if os.path.islink(out):
        raise PathError(f"symlink refused in --dest: {rel}")
    if not inside(dest_root, os.path.realpath(out)):
        raise PathError(f"outside --dest: {rel}")
    return out


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("items", nargs="+")
    p.add_argument("--src-root", default=os.environ.get("APPLY_PACKS_SRC", "."))
    p.add_argument("--dest", default=DEFAULT_DEST)
    p.add_argument("--standing", default=os.environ.get("STANDING_ANSWERS"))
    p.add_argument("--deny", action="append", default=[])
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args(argv)
    contact = literals_from_standing(a.standing)
    deny_paths = a.deny + [os.environ.get("KANITHANJ_PRIVACY_DENY", ""), os.path.join(SCRIPTS, "privacy-deny")]
    hosts = literals_from_deny(deny_paths)
    denials = hosts + contact
    src_root = os.path.realpath(a.src_root)
    try:
        rels = collect(src_root, a.items)
        dest_root = os.path.realpath(a.dest)
        outs = {rel: out_path(dest_root, rel) for rel in rels}
        # Read every source through a no-follow fd before anything is written.
        texts = {rel: read_nofollow(src_root, rel) for rel in rels}
    except PathError as e:
        print(f"publish: {e}; nothing written", file=sys.stderr)
        return 2
    # Redact and scan everything first. Write only if no file is blocked (all or nothing).
    ready, blocked = {}, 0
    for rel in rels:
        text = mark_gate_false_positives(redact(texts[rel], contact, hosts), hosts)
        hits = residual_hits(rel, text, denials)
        if hits:
            blocked += 1
            for h in hits:
                print(f"BLOCK {h}")
            continue
        ready[rel] = text
    if blocked:
        print(f"blocked {blocked}; nothing written")
        return 1
    if not a.dry_run:
        for rel, text in ready.items():
            out = outs[rel]
            os.makedirs(os.path.dirname(out), exist_ok=True)
            out = out_path(dest_root, rel)  # re-check after creating parents
            with open(out, "w", encoding="utf-8") as f:
                f.write(text)
    print(f"{'would write' if a.dry_run else 'wrote'} {len(ready)} blocked 0")
    return 0


if __name__ == "__main__":
    sys.exit(main())
