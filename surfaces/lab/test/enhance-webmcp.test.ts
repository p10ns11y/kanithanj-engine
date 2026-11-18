// WebMCP adapter: feature detection, tool registration with MCP-style results, and an idempotent unregister.
import { describe, it, expect, vi } from 'vitest';
import { detect, register, type ModelContextLike } from '../proto/enhance/webmcp';
import type { LabTool } from '../src/agent-surface';

const NAMES = ['lab_snapshot', 'lab_why', 'lab_point', 'lab_seek'] as const;
const fake = (name: LabTool['name'], run: LabTool['run'] = () => ({ ok: true, data: { name } })): LabTool => ({
  name, description: `does ${name}`, inputSchema: { type: 'object', title: name },
  annotations: { readOnlyHint: name !== 'lab_seek', untrustedContentHint: true }, run,
});
const fakes = () => NAMES.map((n) => fake(n));
const mcOf = (registerTool: (...a: any[]) => unknown, extra: object = {}) => ({ registerTool: vi.fn(registerTool), ...extra });

describe('detect', () => {
  const mc = { registerTool: () => {} };
  it('null for undefined doc and nav', () => expect(detect(undefined, undefined)).toBeNull());
  it('null with no modelContext', () => expect(detect({}, {})).toBeNull());
  it('null for modelContext without registerTool', () => expect(detect({ modelContext: {} }, undefined)).toBeNull());
  it('null when registerTool is not a function', () => expect(detect(undefined, { modelContext: { registerTool: 'yes' } })).toBeNull());
  it("returns the document's over the navigator's", () =>
    expect(detect({ modelContext: mc }, { modelContext: { registerTool: () => {} } })).toBe(mc));
  it("falls back to the navigator's", () => expect(detect({}, { modelContext: mc })).toBe(mc));
  it('never throws on a hostile getter', () =>
    expect(detect({ get modelContext() { throw new Error('nope'); } }, { modelContext: mc })).toBe(mc));
});

describe('register', () => {
  it('registers each tool with its fields passed through', () => {
    const mc = mcOf(() => undefined), tools = fakes();
    register(mc, tools);
    expect(mc.registerTool).toHaveBeenCalledTimes(4);
    tools.forEach((t, i) => {
      const arg = mc.registerTool.mock.calls[i][0];
      expect(arg).toMatchObject({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations });
      expect(typeof arg.execute).toBe('function');
    });
  });

  it('execute returns the JSON of run() as text and isError mirrors !ok', async () => {
    const mc = mcOf(() => undefined);
    const run = vi.fn((input: any) => ({ ok: true as const, data: { echo: input } }));
    register(mc, [fake('lab_point', run), fake('lab_seek', () => ({ ok: false, error: 'rewind only' }))]);
    const [good, bad] = mc.registerTool.mock.calls.map((c) => c[0]);
    expect(await good.execute({ target: 'next' })).toEqual({
      content: [{ type: 'text', text: JSON.stringify({ ok: true, data: { echo: { target: 'next' } } }) }], isError: false,
    });
    expect(run).toHaveBeenCalledWith({ target: 'next' });
    expect(await bad.execute({ t: 9 })).toEqual({
      content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'rewind only' }) }], isError: true,
    });
  });

  it('execute awaits an async run and turns a throw or rejection into an error result', async () => {
    const mc = mcOf(() => undefined);
    const tool = (name: string, run: (i: any) => unknown) => ({ name, description: name, inputSchema: {}, annotations: {}, run });
    register(mc, [
      tool('slow', async (i) => ({ ok: true, data: i })),
      tool('rejects', async () => { throw new Error('bridge down'); }),
      tool('throws', () => { throw new Error('bad input'); }),
    ]);
    const [slow, rejects, throws] = mc.registerTool.mock.calls.map((c) => c[0]);
    const pending = slow.execute({ q: 'x' });
    expect(pending).toBeInstanceOf(Promise);
    expect(await pending).toEqual({ content: [{ type: 'text', text: JSON.stringify({ ok: true, data: { q: 'x' } }) }], isError: false });
    expect(await rejects.execute({})).toEqual({
      content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'Error: bridge down' }) }], isError: true,
    });
    expect(await throws.execute({})).toEqual({
      content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'Error: bad input' }) }], isError: true,
    });
  });

  it('one throwing registerTool does not stop the rest', () => {
    const handles = new Map<string, { unregister: ReturnType<typeof vi.fn> }>();
    const mc = mcOf((t: { name: string }) => {
      if (t.name === 'lab_why') throw new Error('duplicate');
      const h = { unregister: vi.fn() };
      handles.set(t.name, h);
      return h;
    });
    const off = register(mc, fakes());
    expect(mc.registerTool).toHaveBeenCalledTimes(4);
    off();
    expect([...handles.keys()]).toEqual(['lab_snapshot', 'lab_point', 'lab_seek']);
    for (const h of handles.values()) expect(h.unregister).toHaveBeenCalledTimes(1);
  });

  it('unregister calls each handle once and is idempotent', () => {
    const handles: Array<{ unregister: ReturnType<typeof vi.fn> }> = [];
    const unregisterTool = vi.fn();
    const mc = mcOf(() => { const h = { unregister: vi.fn() }; handles.push(h); return h; }, { unregisterTool });
    const off = register(mc as ModelContextLike, fakes());
    off();
    off();
    expect(handles).toHaveLength(4);
    for (const h of handles) expect(h.unregister).toHaveBeenCalledTimes(1);
    expect(unregisterTool).not.toHaveBeenCalled();
  });

  it('falls back to unregisterTool(name) when there is no handle', () => {
    const unregisterTool = vi.fn();
    const off = register(mcOf(() => undefined, { unregisterTool }) as ModelContextLike, fakes());
    off();
    off();
    expect(unregisterTool.mock.calls.map((c) => c[0])).toEqual([...NAMES]);
  });

  it('unregister survives a throwing handle and a context with no unregisterTool', () => {
    const later = vi.fn();
    let n = 0;
    const off = register(mcOf(() => (n++ === 0 ? { unregister: () => { throw new Error('gone'); } } : { unregister: later })), fakes());
    expect(() => off()).not.toThrow();
    expect(later).toHaveBeenCalledTimes(3);
    expect(() => register(mcOf(() => undefined), fakes())()).not.toThrow();
  });
});
