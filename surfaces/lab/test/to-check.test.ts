// To check starts with nothing chosen. An empty tick set confirms zero facts.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Setup } from '../src/app/words';
import type { Claim, Screen } from '../src/today/today';
import { factsView } from '../live/views';

const setup: Setup = { demo: false, jobs: 1, facts: { check: 3 }, applications: 0, listBuilt: true, canAdd: true, ownJobs: true };

function claim(id: string, predicate: string, value: string): Screen['items'][number] {
  const row: Claim = { id, predicate, value, status: 'check', tier: null, evidence: [{ source: 'cv', locator: 'CV', quote: value }] };
  return { kind: 'claim', id, label: value, status: 'check', url: null, row };
}

function waiting(): Screen {
  return {
    view: { screen: 'queue', cursor: 0, mode: 'normal', pending: '', query: '', open: false, why: false, message: null },
    meta: null,
    count: 3,
    items: [
      claim('cv:1', 'statement', 'Led the platform'),
      claim('gh:1', 'language', 'TypeScript'),
      claim('gh:2', 'language', 'TypeScript'),
    ],
    detail: null,
  };
}

function boxes(html: string): { key: string; ids: string[]; checked: boolean }[] {
  return [...html.matchAll(/<input type="checkbox" data-pick="([^"]*)" data-sec="[^"]*" data-ids="([^"]*)"([^>]*)>/g)].map((m) => ({
    key: m[1],
    ids: m[2].split(' ').filter(Boolean),
    checked: m[3].includes('checked'),
  }));
}

// What the primary button would send: only ids on checked rows, the same set confirmTicked reads.
function confirmedIds(html: string): string[] {
  return boxes(html).filter((b) => b.checked).flatMap((b) => b.ids);
}

describe('To check', () => {
  it('opens with nothing ticked, so the primary button confirms zero facts', () => {
    const html = factsView(waiting(), setup, null);
    const rows = boxes(html);
    expect(rows.length).toBe(2);
    expect(rows.every((r) => !r.checked)).toBe(true);
    expect(confirmedIds(html)).toEqual([]);
    expect(html).toContain('id="pick-n">0<');
    expect(html).toContain('data-confirm disabled');
    expect(html).toContain('>Choose what is true</button>');
    expect(html).not.toMatch(/Confirm \d+ as true/);
    expect(html).not.toMatch(/untick anything|starts ticked|confirm the rest|one go/i);
    expect(html).toContain('data-pick-all="cv"');
    expect(html).toContain('data-fix="cv:1"');
    expect(html).toContain('data-cmd=":reject cv:1"');
  });

  it('enables confirm for the ticked rows only', () => {
    const one = factsView(waiting(), setup, null, new Set(), new Set(['cv:1']));
    expect(boxes(one).filter((b) => b.checked).map((b) => b.key)).toEqual(['cv:1']);
    expect(confirmedIds(one)).toEqual(['cv:1']);
    expect(one).toContain('id="pick-n">1<');
    expect(one).toContain('>Confirm 1 as true</button>');
    expect(one).not.toContain('data-confirm disabled');

    const skill = factsView(waiting(), setup, null, new Set(), new Set(['skill:typescript']));
    expect(confirmedIds(skill).sort()).toEqual(['gh:1', 'gh:2']);
    expect(skill).toContain('>Confirm 1 as true</button>');
    expect(skill).not.toContain('data-ids="cv:1" checked');
  });

  it('keeps the confirm bar on screen, with a quiet disabled button at least 44px', () => {
    // Stryker's in-place backup rewrites import.meta.url into .stryker-tmp, and live/app.css is not copied there.
    const here = fileURLToPath(import.meta.url).replace(/\/\.stryker-tmp\/backup-[^/]+/, '');
    const css = readFileSync(join(dirname(here), '../live/app.css'), 'utf8');
    expect(css).toMatch(/\.confirm-bar \{[^}]*position:\s*fixed/);
    expect(css).toMatch(/\.confirm-bar \{[^}]*z-index:\s*13/);
    expect(css).toMatch(/\.confirm-bar button \{[^}]*min-height:\s*52px/);
    expect(css).toMatch(/\.confirm-bar button\[disabled\] \{[^}]*opacity:\s*1/);
    expect(css).toContain('bottom: calc(74px + env(safe-area-inset-bottom))');
  });
});
