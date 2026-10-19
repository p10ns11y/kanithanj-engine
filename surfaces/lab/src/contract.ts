// Core event contract (plan §3). The lab reads these and nothing else.
export const SYSTEMS = ['det', 's1', 's2', 'human'] as const;
export type System = (typeof SYSTEMS)[number];
export interface CoreEvent {
  t: number; run_id: string; step: string; status: string; system: System;
  si_used: boolean; confidence: number | null; model: string | null;
  escalated_from: 's1' | null; cache: 'hit' | 'miss' | null; data: Record<string, any>;
}
const REQUIRED = ['t', 'run_id', 'step', 'status', 'system', 'si_used', 'confidence', 'model', 'escalated_from', 'cache', 'data'] as const;

export function parseEvent(o: any): CoreEvent {
  for (const k of REQUIRED) if (!(k in o)) throw new Error(`event missing ${k}`);
  if (!SYSTEMS.includes(o.system)) throw new Error(`bad system ${o.system}`);
  return o as CoreEvent;
}
export const parseStream = (jsonl: string): CoreEvent[] =>
  jsonl.split('\n').filter((l) => l.trim()).map((l) => parseEvent(JSON.parse(l)));
