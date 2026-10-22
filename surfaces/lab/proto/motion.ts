// r6 polish: entrance motion for the stage. Presentation only: it watches #app for new markup and eases it in.
// It never reads or changes the flow, events or taps. Off when prefers-reduced-motion is set.
import { gsap } from 'gsap';

const app = document.getElementById('app');
const still = matchMedia('(prefers-reduced-motion: reduce)');
let lastTitle = '', lastState = '';

if (app && gsap) new MutationObserver(() => {
  if (still.matches) return;
  const title = app.querySelector('.now h2')?.textContent ?? '', state = document.body.dataset.state ?? '';
  if (title !== lastTitle) {
    gsap.fromTo(app.querySelector('.now'), { y: 10, autoAlpha: 0.4 }, { y: 0, autoAlpha: 1, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity,visibility' });
    gsap.fromTo(app.querySelector('.next'), { scale: 0.92 }, { scale: 1, duration: 0.5, ease: 'back.out(2)', delay: 0.08, clearProps: 'transform' });
  }
  if (state !== lastState && state === 'ranked') {
    gsap.fromTo(app.querySelectorAll('.card'), { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.5, stagger: 0.06, ease: 'power3.out', clearProps: 'transform,opacity,visibility' });
  }
  // Narrow screens: keep the current station in view inside the scrollable strip.
  const rail = app.querySelector<HTMLElement>('.stations'), now = app.querySelector<HTMLElement>('.st-now');
  if (rail && now && rail.scrollWidth > rail.clientWidth) rail.scrollLeft = now.offsetLeft - rail.offsetLeft - 16;
  lastTitle = title; lastState = state;
}).observe(app, { childList: true });
