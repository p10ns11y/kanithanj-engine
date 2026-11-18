// Opt-in SI agent surface for the live pages (WebMCP). Off by default: ?agent=on turns it on and is remembered
// locally, ?agent=off or the badge button turns it off. Read and navigate only; the tools and their rules live in
// src/live/agent.ts. Never loaded by the confirm page, never active in Tauri.
import { liveTools, optIn, AGENT_KEY, type LivePort } from '../src/live/agent';

export async function enhance(page: 'index' | 'today', port: LivePort, mount: HTMLElement): Promise<void> {
  if ('__TAURI_INTERNALS__' in window) return;
  let stored: string | null = null;
  try { stored = localStorage.getItem(AGENT_KEY); } catch { /* no storage: the query string still decides */ }
  const { on, store } = optIn(location.search, stored);
  if (store) try { localStorage.setItem(AGENT_KEY, store); } catch { /* this visit only */ }
  if (!on) return;
  const { detect, register } = await import('../proto/enhance/webmcp');
  const mc = detect();
  const off = mc ? register(mc, liveTools(port, page)) : () => {};
  if (mc) addEventListener('pagehide', off);

  const badge = document.createElement('p');
  badge.className = 'agent-badge';
  badge.setAttribute('role', 'status');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'turn off';
  btn.addEventListener('click', () => {
    try { localStorage.setItem(AGENT_KEY, 'off'); } catch { /* off for this visit */ }
    off();
    badge.remove();
  });
  badge.append(mc ? 'SI agent tools on · ' : 'SI agent tools on · this browser has no WebMCP · ', btn);
  mount.append(badge);
}
