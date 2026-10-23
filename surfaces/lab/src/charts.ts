// The lab's view of the shared chart JSON (contract/statecharts). The Rust core runs and persists the
// charts; here XState runs the same definitions so views mirror them. Guards are looked up by name.
import { setup, createActor } from 'xstate';

export type GuardTable = Record<string, boolean>;

export function chartMachine(def: object, guards: GuardTable) {
  const named = Object.fromEntries(Object.keys(guards).map((n) => [n, () => guards[n] === true]));
  return setup({ guards: named }).createMachine(def as never);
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
