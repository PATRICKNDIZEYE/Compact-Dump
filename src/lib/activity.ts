// Background refreshes (overview, health) must not keep an unattended session alive: the gateway's 30-minute idle clock restarts on every request.
// So polling only runs while someone has touched the page in the last 10 minutes.
const WINDOW = 10 * 60_000;
let lastInput = Date.now();
if (typeof window !== 'undefined') {
  const mark = () => { lastInput = Date.now(); };
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const) window.addEventListener(ev, mark, { passive: true });
}
export const userIsActive = (now = Date.now()) => now - lastInput < WINDOW;
/** `refetchInterval` value: polls every `ms` while the operator is around, pauses otherwise. */
export const pollWhileActive = (ms: number) => () => (userIsActive() ? ms : false);
