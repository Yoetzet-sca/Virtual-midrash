// Sharing a class: the phone's own share sheet, a WhatsApp shortcut, or a copied link, and for a class that is playing,
// the choice to send it starting from this moment. Every link is the class's share page, which carries the title,
// summary and picture that WhatsApp and Messages show.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AppData, ClassItem } from './types';
import { usePlayer } from './player';
import { classShare, clock } from './util';
import { IShare } from './icons';

let sharing: ClassItem | null = null;
const subs = new Set<() => void>();
export const openShare = (c: ClassItem | null) => { sharing = c; subs.forEach((f) => f()); };
// Going to another page puts the sheet away: it belongs to the class that was on screen.
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { if (sharing) openShare(null); });

const fullUrl = (c: ClassItem, at: number) => {
  const base = location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '');
  const path = classShare(c);
  const url = path.startsWith('/') ? base + '#' + path : base + path;
  return at > 0 ? url + (url.includes('#') ? '' : `?t=${Math.floor(at)}`) : url;
};

export function ShareSheet({ data }: { data: AppData }) {
  const c = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => sharing);
  const p = usePlayer();
  const [from, setFrom] = useState(false);
  const [copied, setCopied] = useState(false);
  // The moment is the one showing when the sheet opened: it does not tick on while someone decides where to send it.
  const [now, setNow] = useState(0);
  useEffect(() => { setFrom(false); setCopied(false); setNow(c && p.cls?.id === c.id && c.sid ? Math.floor(p.time) : 0); }, [c]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!c) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && openShare(null); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [c]);
  if (!c) return null;
  const t = data.teachers.find((x) => x.id === c.teacherId);
  // "From this point" is offered for our own audio while it is the class in the player and at least ten seconds in.
  const at = from && now > 10 ? now : 0;
  const url = fullUrl(c, at);
  const text = `${c.title} — ${t?.name || 'Kol SCA'}`;
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => openShare(null), 900); } catch { setCopied(false); } };
  return (
    <div className="sheet-back fixed" onClick={() => openShare(null)}>
      <div className="sheet share" role="dialog" aria-label="Share this class" onClick={(e) => e.stopPropagation()}>
        <h2>Share class</h2>
        <p className="muted flush">{text}</p>
        {now > 10 && <label className="share-from"><input type="checkbox" checked={from} onChange={(e) => setFrom(e.target.checked)} /><span>Start at {clock(now)}</span></label>}
        <a className="btn wide wa" href={'https://wa.me/?text=' + encodeURIComponent(`${text}\n${url}`)} target="_blank" rel="noreferrer" onClick={() => setTimeout(() => openShare(null), 300)}>Send on WhatsApp</a>
        {typeof navigator.share === 'function' && <button className="btn wide ghost" onClick={async () => { try { await navigator.share({ title: text, text, url }); openShare(null); } catch { /* closed without sharing */ } }}><IShare size={18} /> More ways to share</button>}
        <button className="btn wide ghost" onClick={copy}>{copied ? 'Link copied ✓' : 'Copy link'}</button>
        <button className="textlink center" onClick={() => openShare(null)}>Cancel</button>
      </div>
    </div>
  );
}
