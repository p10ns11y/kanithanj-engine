# Claude apply guide

Times are Europe/Stockholm. You fill. He submits. Engine: `p10ns11y/kanithanj`. Record: `thecuriousts/ensembly` (opportunity-finder).

## Where to run

1. Apply, fill forms, and read his ledger, packs, or standing answers **only on mac-mini**.
2. Never put his personal data in Claude's cloud sandbox, and never apply from there.
3. The sandbox may only check public posting URLs for liveness.

## Hard rules

1. Submit only roles on his approved batch list (`$BUNDLE/BATCH-APPROVED.md`, dated, one pack path per line, written from his yes in chat). Before Submit, run `python3 scripts/apply_packs/submit_guard.py --bundle "$BUNDLE" --pack "$PACK" --ledger "$KANITHANJ_LEDGER"` from this repo. A non-zero exit stops before Submit; do not bypass. The ledger path is required and must exist. A pass claims the posting (normalized company plus posting id or URL, and the posting id and canonical URL on their own); a later run, including after a crash, exits non-zero. A second pack for the same posting is refused, even when the company name differs. Anything not on the list, a posting that changed, a missing ledger, or a role already claimed or recorded: stop before Submit and ask.
2. Every answer comes from the verified pack and `CLAIMS.md`. Do not invent. Interview and application answers must be genuine.
3. Check the posting is live first. Check the Ensembly ledger and TRACKER for duplicates. After he submits, record it in the ledger and in ensembly, idempotently.
4. No phone number, email, or real data in git. The standing answers file never goes into git.
5. Never print secrets or standing-answer values. No sign-ups or payments without his yes. Captchas and SSO go to him.
6. Unverified claims stay out. Do not write “5+ years of distributed systems” or “customer-facing work” unless `CLAIMS.md` has a source for that line.
7. Leave `KANITHANJ_LIVE_SUBMIT` unset. Do not pass `--live`. Nothing in MCP or ACP submits.
8. In any commit or PR, use host aliases only: `laptop-1`, `mac-mini`.

```mermaid
flowchart TD
  A[1 Pick next role] --> B[2 Live? Dedupe? No placeholders?]
  B -->|fail| X[Skip or ask him]
  B -->|ok| C[3 Fill from pack + CLAIMS]
  C --> D{4 On the list, not claimed, not recorded?}
  D -->|yes, every field sourced| F[Submit]
  D -->|no, or a field has no source| E[STOP. Ask him]
  F --> G[5 Record ledger + ensembly]
  E --> G
```

Bundle on mac-mini: `~/Work/archive/kanithanj-apply-2026-11-20`.
Standing answers: `~/.local/share/kanithanj/standing-answers.local.json` (0600, never print).

## 0. Setup once

1. Confirm you are on mac-mini, not a cloud sandbox.
2. Clone and build kanithanj (need `main` at or after `797fe8cc`):

```sh
git clone https://github.com/p10ns11y/kanithanj.git ~/kanithanj
cd ~/kanithanj
git checkout main
git pull --ff-only origin main
git rev-parse --short=8 HEAD   # must be 797fe8cc or later
cargo build -p kanithanj-cli -p kanithanj-autoapply
```

3. Update and rebuild ensembly (need `master` at or after `e3a4d33`). The binary on PATH today has no `apps` command until this build:

```sh
cd ~/ensembly
git fetch origin
git checkout master
git pull --ff-only origin master
git rev-parse --short=7 HEAD   # must be e3a4d33 or later
cargo build -p ensembly-kernel --features opportunity-finder
sh scripts/install.sh --update --harness claude
ensembly apps --help           # must list apps
```

4. Load Claude skills: `ensembly`, `record-layer`, `verified-retrieve`.
5. Install the Ashby dry-run filler:

```sh
cd ~/kanithanj/surfaces/auto-apply && npm install
export CHROME_PATH="$(ls -1 "$HOME/Library/Caches/ms-playwright"/chromium-*/chrome-mac*/Chromium.app/Contents/MacOS/Chromium 2>/dev/null | head -1)"
test -n "$CHROME_PATH" && test -x "$CHROME_PATH"
```

6. Set env (names only; never print values). Leave `KANITHANJ_LIVE_SUBMIT` unset:

```sh
export BUNDLE="$HOME/Work/archive/kanithanj-apply-2026-11-20"
export KANITHANJ_LEDGER="$BUNDLE/ledger/ledger.jsonl"
export KANITHANJ_AUDITS="$BUNDLE/ledger/company-audits.jsonl"
export ENSEMBLY_WRITER="mac-mini"
# optional: KANITHANJ_DATA_DIR  KANITHANJ_CONFIRMATIONS  KANITHANJ_CV_SOURCE  KANITHANJ_CV_PUBLIC
```

7. Checklist — all must pass before the first role:

```sh
git -C ~/kanithanj rev-parse --short=8 HEAD          # >= 797fe8cc
git -C ~/ensembly rev-parse --short=7 HEAD           # >= e3a4d33
git -C ~/ensembly branch --show-current              # master
ensembly apps --help
test -r "$KANITHANJ_LEDGER" -a -r "$KANITHANJ_LEDGER.writer-hash"
test -r "$KANITHANJ_AUDITS"
ensembly apps validate --ledger "$KANITHANJ_LEDGER"
test -f ~/.local/share/kanithanj/standing-answers.local.json
stat -f '%Lp' ~/.local/share/kanithanj/standing-answers.local.json     # must be 600
```

## 1. Pick the next role

Ready packs first. Skip if closed or already applied. Packs live under `$BUNDLE/apply-packs/`.

1. **Viaplay Group — Fullstack AI Engineer, AI Lab** (the only READY card; nothing else becomes READY until this is Submitted or Skipped). Pack: `2026-11-18-daily/viaplay-fullstack-ai-engineer-ai-lab`. Teamtailor: fill by hand.
2. Other packs marked Ready to submit, after a live check. Many are from 28 Oct–13 Nov and may have closed. **Supabase — Software Engineer, AI Tooling** is Ready but skeptic-pending: `2026-11-18-real/supabase-swe-ai-tooling`.
3. After Viaplay is Submitted or Skipped, the 19 Nov queued packs: TV4 Senior Product Engineer (Content Delivery); Backlight Staff AI Engineer; Nordea Senior Software Engineer — AI-Assisted Legacy Modernisation (deadline 1 Dec 2026).
4. Western Europe drafts only after he answers the remaining placeholders. He already said all three may go ahead, visa Yes (same as 26 Oct), CV unchanged. Order: Cursor FDE Western Europe, then Cursor AI Deployment Manager, then xAI Sr Backend (London). Still open in every pack: the kanithanj.ai one-liner. Also open: FDE opinion line; Deployment Manager “weeks of manual conversion”; xAI legal name, native-script name, how he heard, confirmation he never worked at SpaceX / xAI / X, and any distributed-systems work he wants named. Fill the rest from the pack; leave those fields for him.

Do not pick:

- Cursor FDE EMEA (submitted 26 Oct 2026, 20:08).
- The 11 Nov FDE Western Europe pack (superseded by the 19 Nov draft, same posting).
- Tandem Health Product Engineer (already submitted; duplicate notice 18 Nov).

A prepared ledger row warns and does not block. Any other status blocks.

## 2. Before each role

1. Open the pack. Read `FIT FLAGS` first. Set `PACK` to the pack directory and `URL` to the apply link in `PACK.md`.
2. Check the posting is live (public URL only; this check may run anywhere):

```sh
curl -sI -o /tmp/live.hdr -w '%{http_code} %{url_effective}\n' --max-redirs 5 "$URL"
```

If it is not live (4xx/0, unlisted, or “no longer accepting”), skip, note closed, and do not fill.

3. Check duplicates:

```sh
ensembly apps validate --ledger "$KANITHANJ_LEDGER"
kanithanj dedupe --ledger "$KANITHANJ_LEDGER" --company "<company>" --role "<role>"
grep -i "<company>" "$BUNDLE/TRACKER.md"
```

If already applied or blocked, skip. If the seal is missing, stop and ask; do not rewrite the hash.

4. Check the pack has no unfilled placeholders:

```sh
grep -nE 'PLACEHOLDER|QUESTION FOR HIM' "$PACK"/PACK.md "$PACK"/SUBMIT-READY.md "$PACK"/CLAIMS.md
```

If a match remains and he has not answered it in this session, leave that field for him and do not invent a value.

## 3. Fill the form

1. Use only `PACK.md`, `SUBMIT-READY.md`, `CLAIMS.md`, and standing answers. Paste only lines with a source in `CLAIMS.md`.
2. Delete every `[PLACEHOLDER]` and `[QUESTION FOR HIM]` bracket before pasting. If a bracket remains, stop and ask him.
3. Ashby forms (including Cursor careers) — dry-run only, stops before Submit:

```sh
cd ~/kanithanj/surfaces/auto-apply
node ashby.mjs --pack "$PACK" --url "$URL" --ledger "$KANITHANJ_LEDGER" --audits "$KANITHANJ_AUDITS"
```

4. Not Ashby — fill in the browser from the pack, and still stop before Submit: xAI is Greenhouse; Viaplay, TV4 and Backlight are Teamtailor; Nordea is a careers-site form.

## 4. Batch approval, then submit

1. Before submitting, draft up to 20 roles through steps 1–3. Show him one list: company, role, link, FIT FLAGS, open fields. He approves once.
2. Write the approved pack paths to `$BUNDLE/BATCH-APPROVED.md` with the date. Only his chat yes adds a line.
3. For each listed role, run `python3 scripts/apply_packs/submit_guard.py --bundle "$BUNDLE" --pack "$PACK" --ledger "$KANITHANJ_LEDGER"` first. A non-zero exit stops that role (not on the list, the posting changed, the ledger is missing, already recorded, or already claimed). A passing run claims the posting under `BATCH-ATTEMPTS/` next to `BATCH-APPROVED.md` and next to the ledger, then fsyncs those directories, before it exits 0. A later run, including after a crash, exits non-zero, so the posting is not submitted again. Only a `prepared` ledger row is skipped; a missing or other status blocks. A retry needs every related claim file removed from both `BATCH-ATTEMPTS/` directories, the one next to `BATCH-APPROVED.md` and the one next to the ledger. Each claim file holds its key on the first line (`pack|…`, the company key, `id|…`, or `url|…`); read those files to find the ones for that posting. Remove them only when the form was not submitted and the ledger has no row for it. Then submit. No per-role ask when the guard passes.
4. Stop on that role and ask him only if: it is not on the list, the posting closed or changed, a form field has no source in `CLAIMS.md` or standing answers, or a captcha, SSO, sign-up or payment appears. Continue with the next role.
5. A list is valid for that batch only. New roles need a new list.

## 5. After submit

Do this only after he has submitted, or after you submitted on his explicit yes. Never edit a ledger line. The same link + stage + payload is a no-op; a different payload with the same key is refused.

1. Append the submitted row (use the real submit time and the CV label from the pack):

```sh
ensembly apps append --ledger "$KANITHANJ_LEDGER" \
  --company "<company>" --role "<role>" \
  --link "<posting URL>" --apply-url "<form URL>" \
  --status submitted --submit-time "<RFC3339>" --cv-version "<label from pack>"
```

2. Import into the record log:

```sh
ensembly record apps import
```

3. Record that he submitted (idempotent by key; use the canonical posting link as `key`):

```sh
kanithanj mcp --allow mark_submitted
# then call mark_submitted with key=<canonical posting link>
```

4. Optional tracker refresh:

```sh
ensembly apps export --tracker --join "$BUNDLE/TRACKER.md" --out-dir /tmp/tracker-export
```

## 6. When stuck

1. Captcha or SSO: stop and hand it to him. Do not bypass.
2. An unknown question, or a field with no source in `CLAIMS.md`: stop and ask him. Never invent.
3. Sign-up or payment prompt: stop. No action without his yes.
4. Unverified claim (distributed systems, customer-facing work, or anything not in `CLAIMS.md`): leave the field blank and ask him.
5. Filler or gate error, missing ledger seal, or a blocked dedupe: stop and show him the error. Do not `--force` without his reason and yes.
