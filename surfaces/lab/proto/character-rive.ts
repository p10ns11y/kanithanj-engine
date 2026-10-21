// SI character: Rive state machine "SI" from the local si-character.riv (view-model number listenerState 0..5).
// Wasm and .riv are bundled, nothing is fetched from the network. If Rive fails, a 2D stand-in shows the state.
import { Rive, RuntimeLoader } from '@rive-app/canvas';
import wasmUrl from '@rive-app/canvas/rive.wasm?url';
import { RIVE_INDEX, type CharState } from '../src/character';

export function mountCharacter(el: HTMLElement) {
  el.innerHTML = '<canvas width="160" height="160" aria-hidden="true"></canvas><div class="char2d" role="img"></div>';
  const canvas = el.querySelector('canvas')!, stand = el.querySelector<HTMLElement>('.char2d')!;
  let vm: any = null, cur: CharState = 'idle';
  try {
    RuntimeLoader.setWasmUrl(wasmUrl);
    const r = new Rive({ src: './si-character.riv', canvas, autoplay: true, stateMachines: 'SI', autoBind: true,
      onLoad: () => { r.resizeDrawingSurfaceToCanvas(); vm = (r as any).viewModelInstance; el.dataset.rive = vm ? 'on' : 'off'; set(cur); },
      onLoadError: () => { el.dataset.rive = 'off'; } });
  } catch { el.dataset.rive = 'off'; }
  function set(s: CharState) {
    cur = s; el.dataset.state = s; stand.setAttribute('aria-label', `SI: ${s.replace('_', ' ')}`);
    try { if (vm) vm.number('listenerState').value = RIVE_INDEX[s]; } catch { /* stand-in keeps showing the state */ }
  }
  return { set };
}
