// One thing plays at a time. The app has four kinds of player (its own audio, YouTube, Spotify, Instagram) and each
// one that starts says so here; every other one that hears it stops itself. Before this, each pair was handled
// case by case, and a pair nobody had thought of (an Instagram video started under a playing YouTube one) both played.
let seq = 0;
export const soloId = (kind: string) => `${kind}:${++seq}`;
export const claim = (id: string) => dispatchEvent(new CustomEvent('kol:solo', { detail: id }));
export function onOther(id: string, stop: () => void) {
  const h = (e: Event) => { if ((e as CustomEvent<string>).detail !== id) stop(); };
  addEventListener('kol:solo', h);
  return () => removeEventListener('kol:solo', h);
}
