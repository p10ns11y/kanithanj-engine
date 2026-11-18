// Prepare must fail out loud. The bridge answers /api/run/prepare with { run } or { error }; without a run there is
// nothing to apply to, so the page stays on the list and says why instead of showing an empty apply step.

export function prepareProblem(res: { run?: unknown; error?: unknown } | null, url: string | null, pack: { dir: string; file: string } | null): string | null {
  if (typeof res?.run === 'string' && res.run) return null;
  if (!url) return pack ? `This pack has no posting link. Add a “**Link:** https://…” line to ${pack.dir}/${pack.file}, then press Prepare again.` : 'This row has no posting link, so there is nothing to prepare.';
  if (res?.error === 'not in index') return 'This posting is not in the job index, so there is nothing to prepare. Refresh the index, then try again.';
  return `Could not prepare this one (${String(res?.error ?? 'no run came back')}). Nothing was started.`;
}
