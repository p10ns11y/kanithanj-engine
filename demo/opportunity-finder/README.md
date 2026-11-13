# Opportunity Finder demo

A fixture-profile demo: the invented ranking-quality profile goes in, and a ranked shortlist comes out, with a `text_fit` score, a why line, and the main gaps. There is no account and nothing is submitted.

## Offline

Open `index.html` in a browser, with no network. Fonts are bundled in `fonts/` under the SIL Open Font License. The shortlist in `shortlist.json` is the output of:

```
kanithanj finder --fixtures eval/ranking-quality --json --out demo/opportunity-finder/shortlist.json
```

Rebuild the page with `python3 demo/opportunity-finder/scripts/build-demo.py`.

A live-board run is optional and must be labelled: `kanithanj finder --live --postings <local file>`. The command never fetches a board and never submits.

## What you can become

The chart is drawn with [Minicharts](https://april-zhu.com/minicharts) (MIT, April Zhu, 2026). The engine, licence and notice are in `vendor/minicharts/`. Trail-post height is the `text_fit` score, to scale, from the same frozen fixture numbers. The profile is a fixture, not a real person.

Young Serif, Gaegu and DM Sans are bundled so the page does not load Google Fonts.

## CI

`scripts/chart-license-guard.py` fails if output or assets from a chart skill whose free licence bans product use are present.
