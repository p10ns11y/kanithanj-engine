# Dedupe before a pack

`kanithanj dedupe --company <name> --role <title>` compares one company and role with the application ledger and with an ATS confirmation index. `today` runs that check before the hard rules and the daily cap, so a blocked row never takes the same-firm slot and the next role at that company can still be picked. `pack` runs the same check before it writes.

Before Submit, `scripts/apply_packs/submit_guard.py` uses the same ledger rule. Set `--ledger` or `$KANITHANJ_LEDGER`. If neither is set, or the file does not exist, the guard exits non-zero. An empty file is a valid empty ledger. Only a `prepared` row is skipped. A missing status, or any other status, blocks when the company and posting match. The claim writes the normalized company plus the posting id or canonical URL, and also the posting id and the canonical URL on their own, using the same `link_key` and `posting_id` as `scripts/apply_packs/already_applied.py`. A second pack is refused when any of those keys is already claimed, including from another batch directory that shares the ledger, and including the same URL under a different company name. `link_key` keeps job query keys (`gh_jid`, `ashby_jid`, `jid`, `jobId`, `job_id`, `jobid`, `career_job_req_id`, `requisitionId`, `reqId`, `req`), lowercased and sorted, and drops tracking keys such as `utm_*`, `gh_src`, `ref`, `source`, and `lever-source`.

The ledger is required. Set `--ledger` or `$KANITHANJ_LEDGER`. If neither is set, the path is missing, or a line is not JSON, `dedupe`, `today`, and `pack` exit non-zero. An empty file is a valid empty ledger. `--skip-dedupe --reason <text>` is the only way past a missing ledger. The reason is appended to `<home>/dedupe-force.jsonl` and must not contain `@`. `today --skip-dedupe` writes one line per posting, with that company and role. A day with no postings writes `all` for both.

A match on an application blocks and names the date, the source, and the status. `--force` on `dedupe` and `pack` is accepted only with `--reason`. `today` does not take a global `--force`. It clears one pair only: `--force-company <name> --force-role <title> --reason <text>`.

A blocked row is written to `drops.json` with reason `dedupe` and that same text. When every row is blocked, `today` still exits 0 and the pick event carries the reasons.

A prepared ledger row, or a posting marked `evergreen`, is a warning. It does not block. Any other status blocks, including a missing status and a status the ledger does not recognise. The comparison is case-insensitive (`Submitted` blocks). When several ledger rows share an apply link, the latest row wins.

Company names are compared with the firm key (case, punctuation, and a trailing AB, Inc, or Ltd do not count) after a trailing `, <place>` is removed, so `Acme, Stockholm` matches `Acme`. Roles are compared with the title family (a seniority word such as Senior does not count) after a trailing location is removed: ` - Stockholm`, `, Stockholm`, `(Remote)`, a trailing `Remote`, or ` | Berlin`. A leading word stays, so `Remote Sensing Engineer` is not `Sensing Engineer`. `Full Stack` and `Full-Stack` are the same role. A new URL for that same company and role still blocks. The shared firm key and title family used by the hard rules are unchanged.

When several ledger rows share an apply link, the latest row wins. The link match ignores host case, a trailing slash, a trailing `/application`, and tracking query keys. Job query keys stay part of the link.

## Ledger

The ledger is the Ensembly JSONL (`--ledger`, or `$KANITHANJ_LEDGER`). A row blocks when its status is submitted, applied, interview, interviewed, rejected, offer, hired, or in_flight, and also when the status is missing or unknown. `prepared` only warns. The date is the first ten characters of `submit_time`.

## Confirmation index

`--confirmations`, or `$KANITHANJ_CONFIRMATIONS`, is a local JSONL file. One object per line. It is mail metadata, not the mail. It is optional. The ledger is not.

| Field | Meaning |
| --- | --- |
| company | Employer name, as written in the confirmation |
| role | Role title |
| ats | Board name, such as `ashby` |
| received | Date the confirmation arrived, `YYYY-MM-DD` |
| message_id | The mail's message id |

Do not store a body, an email address, or a subject. A key is refused when it matches `email`, `body`, `from`, `to`, `subject`, `html`, or `text` in any case, and when it contains `email` or `body` (for example `Email` or `html_body`).

```json
{"company":"Northwind","role":"Backend Engineer","ats":"ashby","received":"2026-11-01","message_id":"msg-synthetic-1"}
```

Keep this file outside the git checkout.
