// Optional "richer hints" extra (ui-sdk web components, beta). Off unless the person turned it on in More. This
// file and the SDK are one lazy chunk: the page never loads them when the extra is off, and if the load fails the
// page stays exactly as it was (src/live/extras.ts). Only use: the lock in the top bar gets a hint that also opens
// on keyboard focus and on a tap, where the plain page has a title that only a mouse can reach.
export async function load(): Promise<void> {
  await import('@ui-sdk/web/tooltip');
  if (!customElements.get('ui-tooltip')) throw new Error('ui-tooltip was not defined');
}

export function apply(doc: Document = document): void {
  const lock = doc.querySelector<HTMLElement>('.private');
  const text = lock?.getAttribute('title');
  if (!lock || !text) throw new Error('nothing to enhance');
  const tip = doc.createElement('ui-tooltip'), trigger = doc.createElement('ui-tooltip-trigger'), content = doc.createElement('ui-tooltip-content');
  const btn = doc.createElement('button');
  btn.type = 'button'; btn.className = 'private hint';
  btn.append(...lock.childNodes);
  content.setAttribute('side', 'bottom'); content.textContent = text;
  trigger.append(btn); tip.append(trigger, content);
  // The few styles the hint needs travel with it, so the plain page's stylesheet knows nothing of the extra.
  const css = doc.createElement('style');
  css.textContent = 'button.private.hint{border:0;background:none;padding:0 6px;min-width:var(--tap)}'
    + 'ui-tooltip-content{background:var(--ink);color:var(--bg);padding:8px 12px;border-radius:10px;font-size:14px;max-width:260px;z-index:20}';
  doc.head.append(css);
  lock.replaceWith(tip);
}
