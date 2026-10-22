// GSAP step trace on top of the 2D baseline. Optional: if the element or GSAP is missing, nothing breaks.
// Driven only by segments built from events; the scrubber calls back with a time, the page re-derives the screen.
import { gsap } from 'gsap';
import type { Segment } from '../src/trace';

export function mountTrace(el: HTMLElement | null, segs: Segment[], sp: { start: number; end: number }, onSeek: (t: number) => void) {
  if (!el || !gsap || !segs.length) return null;
  const total = sp.end - sp.start || 1;
  el.innerHTML = `<div class="trace-bar">${segs.map((s) =>
    `<div class="seg${s.waits ? ' seg-wait' : ''}" data-step="${s.step}" style="flex:${Math.max(0.4, s.end - s.start)}"><i class="fill"></i><span>${s.step}</span><b class="dots" aria-hidden="true">${s.lanes.map((l) => `<i class="dot-${l}"></i>`).join('')}</b></div>`).join('')}</div>` +
    `<input class="scrub" type="range" min="${sp.start}" max="${sp.end}" step="0.1" value="${sp.start}" aria-label="Scrub the run">`;
  const fills = [...el.querySelectorAll<HTMLElement>('.fill')];
  const scrub = el.querySelector<HTMLInputElement>('.scrub')!;
  scrub.addEventListener('input', () => onSeek(Number(scrub.value)));
  // One tween per segment on a paused timeline; its time is set from the run clock, never played on its own.
  const tl = gsap.timeline({ paused: true });
  segs.forEach((s, i) => tl.fromTo(fills[i], { scaleX: 0 }, { scaleX: 1, ease: 'none', duration: Math.max(0.001, s.end - s.start) }, s.start - sp.start));
  (window as any).tl = tl;
  return {
    update(t: number, progress: number[]) {
      tl.seek(Math.min(total, Math.max(0, t - sp.start)), false);
      progress.forEach((p, i) => fills[i].parentElement!.classList.toggle('seg-done', p >= 1));
      if (document.activeElement !== scrub) scrub.value = String(t);
    },
  };
}
