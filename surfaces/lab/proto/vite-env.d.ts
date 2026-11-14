declare module '*?raw' { const s: string; export default s; }
declare module '*?url' { const s: string; export default s; }
// WebMCP is not in lib.dom yet. Optional on both; proto/enhance/webmcp.ts checks the shape.
interface Document { modelContext?: unknown }
interface Navigator { modelContext?: unknown }
