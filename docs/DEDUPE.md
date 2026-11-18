# Dedupe before a pack

`kanithanj check --dedupe` compares one company and role with the application ledger and with an ATS confirmation index. `today` and `pack` run the same check first.

A match on an application blocks the pack and names the date and the source. `--force` is accepted only with `--reason`. The reason is appended to `<home>/dedupe-force.jsonl`.

A prepared ledger row, or a posting marked `evergreen`, is a warning. It does not block.

Company names are compared with the same firm key as the hard rules (case, punctuation, and a trailing AB, Inc, or Ltd do not count). Roles are compared with the title family (a seniority word such as Senior does not count).

## Ledger

The ledger is the Ensembly JSONL (`--ledger`, or `$KANITHANJ_LEDGER`). A row blocks when its status is submitted, applied, interview, interviewed, rejected, offer, hired, or in_flight. `prepared` only warns. The date is the first ten characters of `submit_time`.

## Confirmation index

`--confirmations`, or `$KANITHANJ_CONFIRMATIONS`, is a local JSONL file. One object per line. It is mail metadata, not the mail.

| Field | Meaning |
| --- | --- |
| company | Employer name, as written in the confirmation |
| role | Role title |
| ats | Board name, such as `ashby` |
| received | Date the confirmation arrived, `YYYY-MM-DD` |
| message_id | The mail's message id |

Do not store a body, an email address, or a subject. A line that contains `email`, `body`, `from`, `to`, `subject`, `html`, or `text` is refused.

```json
{"company":"Northwind","role":"Backend Engineer","ats":"ashby","received":"2026-11-01","message_id":"msg-synthetic-1"}
```

Keep this file outside the git checkout.
