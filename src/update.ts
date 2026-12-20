// Picking up a new version without anyone having to refresh. The site's host keeps handing out the old page for some
// minutes after a publish, so the app asks for a tiny version file (never cached) when it opens, when it comes back to
// the front, and every so often. If a newer build is out, the page reloads itself at a moment that costs nothing:
// never while a class is playing, a video or outside player is open, a form is being filled in, or a sheet is open.
declare const __BUILD__: string;
const mine = typeof __BUILD__ === 'string' ? __BUILD__ : '';
let busy: () => boolean = () => false;
export const setBusy = (f: () => boolean) => { busy = f; };

const inUse = () => busy()
  || document.body.dataset.playing === '1' || document.activeElement?.tagName === 'IFRAME'
  || !!document.querySelector('iframe[src*="youtube"], .sheet-back, .full, .d-back, input:focus, textarea:focus, select:focus')
  || /^#\/(give|reader)/.test(location.hash)
  || [...document.querySelectorAll<HTMLInputElement>('input, textarea')].some((el) => el.type !== 'search' && el.type !== 'range' && el.type !== 'checkbox' && !!el.value);

let waiting = '';
async function check() {
  if (!mine || !navigator.onLine) return;
  try {
    const r = await fetch('./version.json?' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const { v } = await r.json();
    if (v && v !== mine) waiting = v;
  } catch { /* offline or blocked: try again later */ }
  apply();
}
function apply() {
  if (!waiting || inUse()) return;
  // One try per new version every quarter hour, so a host that is slow to catch up can never cause a reload loop.
  const key = 'kol.updated', last = (() => { try { return JSON.parse(sessionStorage.getItem(key) || '{}'); } catch { return {}; } })();
  if (last.v === waiting && Date.now() - last.at < 15 * 60000) return;
  try { sessionStorage.setItem(key, JSON.stringify({ v: waiting, at: Date.now() })); } catch { return; }
  // A fresh address makes the host hand over the new page and not its remembered copy.
  location.replace(location.pathname + '?v=' + encodeURIComponent(waiting) + location.hash);
}
export function startUpdates() {
  if (!mine) return;
  setTimeout(check, 8000);
  setInterval(check, 15 * 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  addEventListener('hashchange', () => setTimeout(apply, 400)); // moving between pages is a natural moment
}
