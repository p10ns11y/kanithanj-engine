#!/usr/bin/env python3
"""Fail if any Rust source silences dead_code, an unused lint or warnings.

Catches allow(...) and expect(...) in #[...] and #![...] attributes,
including multi-line attributes, whitespace variants, and
cfg_attr(..., allow(...)) or cfg_attr(..., expect(...)). Reports file
and line only.
"""
import re
import sys
from pathlib import Path

SKIP_DIRS = {"target", "node_modules"}
SILENCED = re.compile(r"^(?:dead_code|warnings|unused(?:_\w+)?)$")
ATTR_START = re.compile(r"#\s*!?(?![A-Za-z0-9_!/])\s*\[")


IDENT = re.compile(r"[A-Za-z0-9_]")
# 'x', '\'', '\\', '\n', '\x27', '\u{7d}'; a lifetime such as 'a has no closing quote.
CHAR_LIT = re.compile(r"'(?:\\(?:x[0-9A-Fa-f]{2}|u\{[0-9A-Fa-f_]+\}|.)|[^\\'\n])'", re.DOTALL)
BYTE_CHAR_LIT = re.compile(r"b'(?:\\(?:x[0-9A-Fa-f]{2}|.)|[^\\'\n])'")
RAW_START = re.compile(r'(?:br|cr|r)(#*)"')


def blank(text: str) -> str:
    return "".join(ch if ch == "\n" else " " for ch in text)


def strip_comments_and_strings(src: str) -> str:
    out = []
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        prev_ident = i > 0 and (IDENT.match(src[i - 1]) is not None or src[i - 1] == "#")
        if src.startswith("//", i):
            j = src.find("\n", i)
            j = n if j < 0 else j
            out.append(" " * (j - i))
            i = j
        elif src.startswith("/*", i):
            depth, j = 1, i + 2
            while j < n and depth:
                if src.startswith("/*", j):
                    depth += 1
                    j += 2
                elif src.startswith("*/", j):
                    depth -= 1
                    j += 2
                else:
                    j += 1
            out.append(blank(src[i:j]))
            i = j
        elif c in "bcr" and not prev_ident and (m := RAW_START.match(src, i)):
            close = '"' + m.group(1)
            j = src.find(close, m.end())
            j = n if j < 0 else j + len(close)
            out.append(blank(src[i:j]))
            i = j
        elif c == '"' or (c in "bc" and not prev_ident and src.startswith(c + '"', i)):
            j = i + 1 if c == '"' else i + 2
            while j < n and src[j] != '"':
                j += 2 if src[j] == "\\" else 1
            j = min(j + 1, n)
            out.append(blank(src[i:j]))
            i = j
        elif c == "b" and not prev_ident and (m := BYTE_CHAR_LIT.match(src, i)):
            out.append(blank(m.group(0)))
            i = m.end()
        elif c == "'" and (m := CHAR_LIT.match(src, i)):
            out.append(blank(m.group(0)))
            i = m.end()
        else:
            # Lifetimes and labels such as 'a and 'static land here unchanged.
            out.append(c)
            i += 1
    return "".join(out)


def attribute_bodies(src: str):
    for m in ATTR_START.finditer(src):
        depth, j = 1, m.end()
        while j < len(src) and depth:
            if src[j] == "[":
                depth += 1
            elif src[j] == "]":
                depth -= 1
            j += 1
        yield m.start(), src[m.end() : j - 1]


def allow_lists(body: str):
    """Yield the argument text of every allow(...) or expect(...) in an attribute body."""
    for m in re.finditer(r"\b(?:allow|expect)\s*\(", body):
        depth, j = 1, m.end()
        while j < len(body) and depth:
            if body[j] == "(":
                depth += 1
            elif body[j] == ")":
                depth -= 1
            j += 1
        yield body[m.end() : j - 1]


def lint_names(args: str):
    # Drop reason = "..." values and split the lint list.
    args = re.sub(r'reason\s*=\s*"[^"]*"', "", args)
    for part in args.split(","):
        name = part.strip().split("::")[-1].strip()
        name = name.removeprefix("r#")
        if name:
            yield name


def scan(path: Path):
    src = strip_comments_and_strings(path.read_text(encoding="utf-8", errors="replace"))
    for start, body in attribute_bodies(src):
        for args in allow_lists(body):
            if any(SILENCED.match(n) for n in lint_names(args)):
                yield src.count("\n", 0, start) + 1


def rust_files(root: Path):
    for p in sorted(root.rglob("*.rs")):
        if not SKIP_DIRS.intersection(p.relative_to(root).parts):
            yield p


def main(argv):
    root = Path(argv[1] if len(argv) > 1 else ".").resolve()
    hits = 0
    for p in rust_files(root):
        for line in scan(p):
            print(f"{p.relative_to(root)}:{line}: allow or expect of dead_code, unused or warnings")
            hits += 1
    print(f"allow check: {hits} hit(s)")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
