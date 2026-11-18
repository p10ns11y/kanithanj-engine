// Opt-in SI agent surface for the live app (WebMCP). Off by default: ?agent=on or the More menu turns it on and it is
// remembered locally; ?agent=off, the More menu or the badge button turns it off. Read and navigate only; the tools
// and their rules live in src/live/agent.ts. Never active in Tauri.
// The badge is shown only when tools are really registered with this browser. When he turned it on but the browser
// has no WebMCP, nothing is shared and no badge is shown; the More menu says so.
import { liveTools, optIn, AGENT_KEY, type LivePort } from '../src/live/agent';

export interface AgentState { on: boolean; says: string }

export async function enhance(port: LivePort, mount: HTMLElement): Promise<AgentState> {
  if ('__TAURI_INTERNALS__' in window) return { on: false, says: 'SI agent tools are not available in the desktop app.' };
  let stored: string | null = null;
  try { stored = localStorage.getItem(AGENT_KEY); } catch { /* no storage: the query string still decides */ }
  const { on, store } = optIn(location.search, stored);
  if (store) try { localStorage.setItem(AGENT_KEY, store); } catch { /* this visit only */ }
  if (!on) return { on: false, says: 'SI agent tools are off. No agent can read this page.' };
  const { detect, register } = await import('../proto/enhance/webmcp');
  const mc = detect();
  if (!mc) return { on: true, says: 'SI agent tools are switched on, but this browser cannot offer them, so nothing is shared.' };
  const off = register(mc, liveTools(port));
  addEventListener('pagehide', off);

  const badge = document.createElement('p');
  badge.className = 'agent-badge';
  badge.setAttribute('role', 'status');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Turn off';
  btn.addEventListener('click', () => {
    try { localStorage.setItem(AGENT_KEY, 'off'); } catch { /* off for this visit */ }
    off();
    badge.remove();
  });
  const text = document.createElement('span');
  text.textContent = 'SI agent tools are on. An agent in this browser can read Today and search jobs. It cannot press anything or see your facts.';
  badge.append(text, btn);
  mount.append(badge);
  return { on: true, says: 'SI agent tools are on: an agent in this browser can read Today and search jobs. It cannot press anything or see your facts.' };
}
