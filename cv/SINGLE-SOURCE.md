# CV single source

One private CV record is the source of truth. Everything public is a projection
of that record through the allowlist in `public-allowlist.json`. Old paths
become links. The change is revertable.

## Private source and public projection

The private file lives outside git. It may hold fields the public CV does not.
This repository never commits a private record, a phone number, a personal
email, or a home path. The public JSON projection does not include email;
email stays in the private source.

```bash
kanithanj cv project --source "$KANITHANJ_CV_SOURCE" --out "$KANITHANJ_CV_PUBLIC"
kanithanj cv check-public --file "$KANITHANJ_CV_PUBLIC"
```

`cv project` writes only allowlisted fields and refuses if a denied key, a
phone-like string, an email address, or a home-path string would appear.
Phone, email, home path and street address (and their synonyms, at any depth)
are always denied; a custom `--allowlist` cannot turn them back on.
Allowlist field paths are literal dotted names; `*` or other glob characters
are rejected.

`cv check-public` (and `cv project`) then scan remaining public strings.
`check-public` requires `KANITHANJ_CV_SOURCE` and exits non-zero if it is
unset or blank. The only bypass is `--no-known-values`, which prints a
warning on stderr. The private record is never committed or written.
Public strings are denied if they contain those contact values under a
normalised view: lowercase, NFKC, de-obfuscated `at`/`dot` in word,
bracketed, or spaced-literal form; phones compared as national significant
digits (Swedish `+46` / `0046` / trunk `0` stripped); and streets compared
after punctuation folding, Swedish suffix equivalence (`gatan`/`gata`/`g.`,
`vägen`/`väg`/`v.`, `gränd`/`gr.`, `torget`/`torg`/`tg.`, `allé`/`alle`),
`å`/`ä`/`ö` folding, house number (letter suffix optional), and postcode
with or without a space. Values are never printed.

Without a known value, only strong shapes deny: a literal `@` email;
percent-encoded or fullwidth `@`; bracketed `[at]`/`[dot]` (or `(at)` /
`{at}`); a word-form or spaced-dot email right after a contact label
(`email`, `e-mail`, `mail`, `contact`, `reach`, `reach me`, `write to`)
or after `:` / `;` / a list dash; and a phone label (`phone`, `tel`,
`mobile`, `cell`, `ph`) followed by 7 or more digits, even if those
digits look like a date. Everything else that looks like an email is a
non-fatal warning on stderr that includes the JSON path, not a denial.
Phone-shaped numbers on allowlisted fields are refused; six-digit YYYYMM
values are dates only for months 01-12 in 1950-2100, and eight-digit
values must be a real calendar day.
`cv release` writes `public.json` with the same projection (and still refuses
a phone field on the input, as before).

## Old paths become links

```bash
# Point an old path at the private source, or at the public projection.
KANITHANJ_CV_SOURCE=/absolute/path/to/private-cv.json
KANITHANJ_CV_PUBLIC=/absolute/path/to/public.json
bash cv/scripts/link-cv-paths.sh link /absolute/old/path source
bash cv/scripts/link-cv-paths.sh link /absolute/old/path public
# Restore a path that was moved aside:
bash cv/scripts/link-cv-paths.sh revert /absolute/old/path
```

A file that already exists at the old path is moved to
`<path>.pre-single-source` before the link is created. If the path is already a
symlink, the previous link is copied to that backup unless a backup already
exists, so re-running `link` does not lose the original. Revert puts the backup
back and removes the link. Public checkouts and CI should receive the public
projection, never a link to the private file.

`link-cv-paths.sh` is a trusted-local operator tool. It only links or restores
paths the operator passes on the command line, plus the targets in
`KANITHANJ_CV_SOURCE` and `KANITHANJ_CV_PUBLIC`. It normalises those paths with
Python `abspath` and does not follow a final symlink on the old path (so revert
can restore it). It does not sandbox `..` or treat path arguments as untrusted
input. Do not run it on paths you did not choose.

## Stale report

```bash
kanithanj cv stale-report --strict \
  --source "$KANITHANJ_CV_SOURCE" \
  --out "$KANITHANJ_CV_RELEASES" \
  --root /absolute/path/to/copies
```

`--strict` exits 0 when every copy is the source, a released PDF, or a byte
match of the public projection (a symlink to the source is treated as the
source and skipped). This was proven on synthetic fixtures. A clean run on the
operator machine against the live private source is a local check, not part of
this PR.

## Build

The CV checks need the Python packages in `contract/check/requirements.txt`
(jsonschema and its dependencies). Install them in a virtual environment
before `make cv`. Typst 0.13.1 must be on `PATH`.

```bash
python3 -m venv .venv
.venv/bin/pip install -r contract/check/requirements.txt
make cv
```

`make cv` runs `kanithanj cv release`. The data file stays outside git
unless you pass a fixture with `CV_DATA`.

## Golden PDF snapshot

`cv/scripts/check-golden-pdf.sh` rebuilds the ledger CV from the synthetic
fixture `cv/fixtures/cv.synthetic.json` with typst 0.13.1 (the same version CI
installs), `SOURCE_DATE_EPOCH=0`, and the vendored fonts, then checks its
sha256 against `cv/fixtures/golden/cv.synthetic.ledger.SI.pdf.sha256`.

That locks the synthetic PDF. The live CV PDF still needs a one-time sign-off
before its hash is locked. This PR does not commit or lock a live CV PDF.
