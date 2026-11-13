# CV single source

One private CV record is the source of truth. Everything public is a projection
of that record through the allowlist in `public-allowlist.json`. Old paths
become links. The change is revertable.

## Private source and public projection

The private file lives outside git. It may hold fields the public CV does not.
This repository never commits a private record, a phone number, a personal
email that is not already public on the site, or a home path.

```bash
kanithanj cv project --source "$KANITHANJ_CV_SOURCE" --out "$KANITHANJ_CV_PUBLIC"
kanithanj cv check-public --file "$KANITHANJ_CV_PUBLIC"
```

`cv project` writes only allowlisted fields and refuses if a denied key or a
home-path string would appear. `cv release` writes `public.json` with the same
projection (and still refuses a phone field on the input, as before).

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
`<path>.pre-single-source` before the link is created. Revert puts it back and
removes the link. Public checkouts and CI should receive the public projection,
never a link to the private file.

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

## Golden PDF snapshot

`cv/scripts/check-golden-pdf.sh` rebuilds the ledger CV from the synthetic
fixture `cv/fixtures/cv.synthetic.json` with `SOURCE_DATE_EPOCH=0` and checks
its sha256 against `cv/fixtures/golden/cv.synthetic.ledger.SI.pdf.sha256`.

That locks the synthetic PDF. The live CV PDF still needs a one-time sign-off
before its hash is locked. This PR does not commit or lock a live CV PDF.
