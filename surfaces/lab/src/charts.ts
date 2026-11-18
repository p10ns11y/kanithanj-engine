// The lab's view of the shared chart JSON (contract/statecharts). The Rust core runs and persists the
// charts; here XState v6 runs the same definitions so views mirror them. Guards are looked up by name.
// The contract keeps its own JSON shape (string targets, string guard names), which the core reads; v6's loader
// wants transition objects and { type } guard references, so the definition is reshaped here, not in the contract.
import { createActor, machineFromJSON } from 'xstate';

export type GuardTable = Record<string, boolean>;

type Json = Record<string, unknown>;
const transition = (t: unknown): unknown => {
  if (typeof t === 'string') return { target: t };
  if (Array.isArray(t)) return t.map(transition);
  const o = { ...(t as Json) };
  if (typeof o.guard === 'string') o.guard = { type: o.guard };
  return o;
};
// Every transition in the tree: string targets become { target }, string guards become { type }.
export function toV6(node: Json): Json {
  const out: Json = { ...node };
  if (node.on) out.on = Object.fromEntries(Object.entries(node.on as Json).map(([e, t]) => [e, transition(t)]));
  if (node.always) out.always = transition(node.always);
  if (node.states) out.states = Object.fromEntries(Object.entries(node.states as Json).map(([k, v]) => {
    const child = toV6(v as Json);
    // v5 sent a history state with no record to its parent's initial state; v6 wants that default named.
    if (child.type === 'history' && child.target === undefined && typeof node.initial === 'string') child.target = node.initial;
    return [k, child];
  }));
  return out;
}

export function chartMachine(def: object, guards: GuardTable) {
  // Every guard the chart names is known; one missing from the table reads false.
  const names = new Set<string>(JSON.stringify(def).match(/"guard":\s*"[^"]+"/g)?.map((g) => g.split('"')[3]) ?? []);
  for (const n of Object.keys(guards)) names.add(n);
  const named = Object.fromEntries([...names].map((n) => [n, () => guards[n] === true]));
  return machineFromJSON(toV6(def as Json) as never, { guards: named });
}

// Active leaves as dotted paths, e.g. "app.Nav.main.today.list", in document order like the core.
export function leaves(machineId: string, value: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'string') out.push(`${path}.${v}`);
    else for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
      if (child && typeof child === 'object' && Object.keys(child).length === 0) out.push(`${path}.${k}`);
      else walk(child, `${path}.${k}`);
    }
  };
  walk(value, machineId);
  return out;
}

// Run events and return the configuration after each one.
export function runPath(def: { id: string }, guards: GuardTable, events: string[]): string[][] {
  const actor = createActor(chartMachine(def, guards)).start();
  const configs = events.map((type) => {
    actor.send({ type });
    return leaves(def.id, actor.getSnapshot().value);
  });
  actor.stop();
  return configs;
}
