// WebMCP adapter (optional enhancement). Finds the browser's model context and registers tools on it.
// Loaded by dynamic import only; transport only: the tools and their rules live in src/agent-surface.ts (lab)
// and src/live/agent.ts (live pages).
export interface ToolLike { name: string; description: string; inputSchema: object; annotations: object; run(input: any): unknown }

export interface ModelContextLike {
  registerTool(tool: { name: string; description: string; inputSchema: object; annotations?: object; execute(input: any): Promise<unknown> | unknown }): unknown;
  unregisterTool?(name: string): unknown;
}

// document.modelContext first, then navigator.modelContext; null unless registerTool is callable. Never throws.
export function detect(doc: any = (globalThis as any).document, nav: any = (globalThis as any).navigator): ModelContextLike | null {
  for (const host of [doc, nav]) {
    try {
      const mc = host?.modelContext;
      if (mc != null) return typeof mc.registerTool === 'function' ? mc : null;
    } catch { /* a hostile getter is the same as no WebMCP */ }
  }
  return null;
}

// Registers every tool; a tool whose registration throws is skipped. run() may be sync or async; a throw or
// rejection becomes an error result. Returns an idempotent undo for all of them.
export function register(mc: ModelContextLike, tools: ToolLike[]): () => void {
  let undo: Array<() => void> = [];
  for (const t of tools) {
    try {
      const handle: any = mc.registerTool({
        name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations,
        execute: async (input: any) => {
          let result: any;
          try { result = await t.run(input); } catch (e) { result = { ok: false, error: String(e) }; }
          return { content: [{ type: 'text', text: JSON.stringify(result) }], isError: !result?.ok };
        },
      });
      undo.push(typeof handle?.unregister === 'function' ? () => handle.unregister() : () => mc.unregisterTool?.(t.name));
    } catch { /* skip this tool, keep the rest */ }
  }
  return () => {
    const todo = undo;
    undo = [];
    for (const u of todo) { try { u(); } catch { /* already gone */ } }
  };
}
