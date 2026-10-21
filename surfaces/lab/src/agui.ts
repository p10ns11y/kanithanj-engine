// AG-UI client (KSP-53). Reads the `kanithanj serve --agui` SSE stream, or replays the fixture as the same stream
// with no core running, and hands contract events to the existing parser. Transport only: no rules or scores here.
import { parseEvent, parseStream, type CoreEvent } from './contract';

export interface AguiFrame { type: string; rawEvent?: unknown; [k: string]: unknown }

// SSE text -> frames. One JSON object per `data:` block; blank line ends a block; other SSE fields are ignored.
export function parseSse(text: string): AguiFrame[] {
  const frames: AguiFrame[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
    if (data.length) frames.push(JSON.parse(data.join('\n')));
  }
  return frames;
}

// Contract events -> AG-UI frames, the same mapping as the core adapter, with the source event kept in `rawEvent`
// (an AG-UI base-event field) so the stream can be read back without loss.
export function toAgui(events: CoreEvent[]): AguiFrame[] {
  const run = events[0]?.run_id ?? '';
  const out: AguiFrame[] = [{ type: 'RUN_STARTED', threadId: run, runId: run }];
  for (const e of events) {
    const kind = e.status === 'running' ? { type: 'STEP_STARTED', stepName: e.step }
      : e.status === 'done' ? { type: 'STEP_FINISHED', stepName: e.step }
      : e.status === 'needs_user' ? { type: 'CUSTOM', name: 'needs_user', value: { step: e.step, awaits: e.data.awaits, actions: e.data.actions } }
      : { type: 'CUSTOM', name: `step_${e.status}`, value: { step: e.step } };
    out.push({ ...kind, rawEvent: e });
    out.push({ type: 'STATE_DELTA', delta: [{ op: 'add', path: `/steps/${e.step}`, value: e.data }], rawEvent: e });
  }
  out.push({ type: 'RUN_FINISHED', threadId: run, runId: run });
  return out;
}

export const toSse = (frames: AguiFrame[]) => frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('');

const STEP_FRAMES = ['STEP_STARTED', 'STEP_FINISHED', 'CUSTOM'];

// Frames -> contract events. Step frames with `rawEvent` go through parseEvent; step frames without it cannot be
// rebuilt without guessing, so they are counted in `lossy` and left out.
export function fromAgui(frames: AguiFrame[]): { events: CoreEvent[]; lossy: number } {
  const events: CoreEvent[] = [];
  let lossy = 0;
  for (const f of frames) {
    if (!STEP_FRAMES.includes(f.type)) continue;
    if (f.rawEvent === undefined) lossy++;
    else events.push(parseEvent(f.rawEvent));
  }
  return { events, lossy };
}

// Fixture replay with no core running: JSONL -> AG-UI SSE text -> frames -> contract events.
export const replayFixture = (jsonl: string) => fromAgui(parseSse(toSse(toAgui(parseStream(jsonl)))));

// Live: read one run from `kanithanj serve --agui ADDR` (GET /runs/<run_id>; the server closes after the replay).
export async function readRun(base: string, runId: string, get: typeof fetch = fetch) {
  const res = await get(`${base}/runs/${runId}`, { headers: { accept: 'text/event-stream' } });
  if (!res.ok) throw new Error(`agui ${res.status}`);
  return fromAgui(parseSse(await res.text()));
}
