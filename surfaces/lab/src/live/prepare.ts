// Prepare must fail out loud. The bridge answers /api/run/prepare with { run } or { error }; without a run there is
// nothing to apply to, so the page says why, in plain words, instead of showing an empty apply step.

export function prepareProblem(res: { run?: unknown; error?: unknown } | null, url: string | null, pack: { dir: string; file: string } | null): string | null {
  if (typeof res?.run === 'string' && res.run) return null;
  if (!url) return pack ? `This application has no link to its job post. Add a “**Link:** https://…” line to ${pack.dir}/${pack.file}, then try again.` : 'This job has no link to its job post, so it cannot be started.';
  if (res?.error === 'not in index') return 'This job is not in your list any more, so it cannot be started. It may have closed.';
  return `Could not start this one (${String(res?.error ?? 'no answer came back')}). Nothing was started.`;
}
