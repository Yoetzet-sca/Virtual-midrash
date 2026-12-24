// Home as a list: the same classes as the swiping feed, on a page that scrolls. Search at the top, the classes you are
// in the middle of, then everything newest first, with filters. The Feed / List switch in the header moves between the two.
import { useEffect, useMemo, useState } from 'react';
import type { AppData, ClassItem } from '../types';
import { usePrefs, setPrefs, savePosition } from '../store';
import { usePlayer } from '../player';
import { Avatar, ClassRow, DocRow } from '../ui';
import { minutes } from '../util';
import { ICam, IFilm, IFilter, IPlay, ISearch, ISpot, IWave, IX } from '../icons';
import { NONE, FORMATS, LENGTHS, SHOWS, SORTS, activeChips, activeCount, applyFilters, continuing, filterDocs, pickFormat, setFilters, useFilters, type Filters } from '../filters';
import { kept, keep, useKeptScroll } from '../keep';
import { SkeletonRows } from '../states';

export function ViewToggle() {
  const view = usePrefs().homeView || 'feed';
  const seg = (id: 'feed' | 'list', label: string) => <button aria-pressed={view === id} className={view === id ? 'on' : ''} onClick={() => { setPrefs({ homeView: id }); if (!/^#?\/?$/.test(location.hash)) location.hash = '/'; }}>{label}</button>;
  return <div className="viewtog" role="group" aria-label="Show Home as">{seg('feed', 'Feed')}{seg('list', 'List')}</div>;
}

export function Brand() {
  return <div className="feed-brand"><span className="mark sca"><img src="./brand/sca-icon-white.png" alt="Sephardic Community Alliance" /></span><span><strong>Kol SCA</strong><small>Sephardic Community Alliance</small></span><span className="grow" /><ViewToggle /></div>;
}

// The filter sheet. `base` is the list the filters will be applied to, so the button can say how many classes match.
export function FilterSheet({ data, base, reading = 0, onClose }: { data: AppData; base: ClassItem[]; reading?: number; onClose: () => void }) {
  const f = useFilters();
  const prefs = usePrefs();
  const n = useMemo(() => (f.format === 'reading' ? reading : applyFilters(base, f, prefs).length), [base, f, prefs, reading]);
  const count = activeCount(f);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const flip = (key: 'length' | 'show', id: string) => setFilters({ [key]: f[key].includes(id) ? f[key].filter((x) => x !== id) : [...f[key], id] } as Partial<Filters>);
  const ICONS: Record<string, typeof IWave> = { 'p-kol': IWave, 'p-youtube': IFilm, 'p-instagram': ICam, 'p-spotify': ISpot };
  const chip = (label: string, on: boolean, tap: () => void, cls = '', off = false) => { const Icon = ICONS[cls]; return <button key={label} className={'fchip ' + cls + (on ? ' on' : '')} aria-pressed={on} disabled={off} onClick={tap}>{Icon && <Icon size={15} />}{label}</button>; };
  const reads = f.format === 'reading'; // length, saved and played are about classes: switched off while Reading is chosen
  return (
    <div className="sheet-back fixed" onClick={onClose}>
      <div className="sheet filters" role="dialog" aria-label="Filters" onClick={(e) => e.stopPropagation()}>
        <div className="spread"><h2>Filters{count > 0 && <span className="fcount">{count}</span>}</h2><span className="fhead-acts"><button className="textlink" disabled={!count && f.sort === 'recent'} onClick={() => setFilters(NONE)}>Clear all</button><button className="round line fclose" aria-label="Close filters" onClick={onClose}>×</button></span></div>
        <div className="filters-scroll">
          <div className="label">FORMAT</div>
          <div className="chips wrap">{FORMATS.map(([id, label]) => chip(label, f.format === id, () => pickFormat(id), 'p-' + id))}</div>
          <div className="label">LENGTH</div>
          <div className="chips wrap">{LENGTHS.map(([id, label]) => chip(label, f.length.includes(id), () => flip('length', id), '', reads))}</div>
          <div className="label">SHOW</div>
          <div className="chips wrap">{SHOWS.map(([id, label]) => chip(label, f.show.includes(id), () => flip('show', id), '', reads && id !== 'follow'))}
          {reads && <p className="muted small flush">Length, Not played, In progress, Saved and sorting by length apply to classes, not to written pieces.</p>}</div>
          <div className="label">TOPIC</div>
          <div className="chips wrap">{data.topics.map((t) => chip(t, f.topic === t, () => setFilters({ topic: f.topic === t ? '' : t })))}</div>
          <div className="label">SORT</div>
          <div className="chips wrap">{SORTS.map(([id, label]) => chip(label, f.sort === id, () => setFilters({ sort: id }), '', reads && id !== 'recent'))}</div>
        </div>
        <button className="btn wide" onClick={onClose}>Show {n.toLocaleString()} {f.format === 'reading' ? (n === 1 ? 'piece to read' : 'pieces to read') : n === 1 ? 'class' : 'classes'}</button>
      </div>
    </div>
  );
}

// The two filter controls that sit above a list: the Audio only shortcut and the button that opens the sheet.
export function FilterBar({ data, base, reading = 0 }: { data: AppData; base: ClassItem[]; reading?: number }) {
  const f = useFilters();
  const [open, setOpen] = useState(false);
  const count = activeCount(f);
  const quick = (label: string, on: boolean, tap: () => void, icon?: React.ReactNode) => <button className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={tap}>{icon}{label}</button>;
  const u5 = f.length.includes('u5');
  const chips = activeChips(f);
  return <>
    <div className="filterbar" role="group" aria-label="Filters">
      {quick('Audio only', f.format === 'audio', () => setFilters({ format: f.format === 'audio' ? 'all' : 'audio' }), <IWave size={16} />)}
      {quick('Under 5 min', u5, () => setFilters({ length: u5 ? f.length.filter((x) => x !== 'u5') : [...f.length, 'u5'], ...(f.format === 'reading' ? { format: 'all' as const } : {}) }))}
      {quick('Videos', f.format === 'video', () => setFilters({ format: f.format === 'video' ? 'all' : 'video' }))}
      {quick('Reading', f.format === 'reading', () => pickFormat(f.format === 'reading' ? 'all' : 'reading'))}
      <button className="chip outline" onClick={() => setOpen(true)}><IFilter size={16} />Filters{count > 0 && <span className="fcount">{count}</span>}</button>
    </div>
    {/* What is on, in words, each with its own way off, so a filter is never working unseen. */}
    {chips.length > 0 && <div className="factive">
      {chips.map((x) => <button key={x.label} className="fon" onClick={() => setFilters(x.off)} aria-label={'Remove filter: ' + x.label}>{x.label}<IX size={13} /></button>)}
      <button className="textlink" onClick={() => setFilters(NONE)}>Clear all</button>
    </div>}
    {open && <FilterSheet data={data} base={base} reading={reading} onClose={() => setOpen(false)} />}
  </>;
}

export function ContinueRow({ data }: { data: AppData }) {
  const prefs = usePrefs();
  const p = usePlayer();
  const list = useMemo(() => continuing(data.classes, prefs), [data.classes, prefs.positions]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length) return null;
  // Taking one off: a class that is playing is paused first, or the player would put its place straight back.
  const forget = (c: ClassItem) => { if (p.cls?.id === c.id) p.pause(); setTimeout(() => savePosition(c.id, null), 60); };
  return <>
    <div className="spread"><div className="label">CONTINUE LISTENING</div><a className="textlink" href="#/saved">View all</a></div>
    <div className="cont-row">
      {list.map((c) => {
        const t = data.teachers.find((x) => x.id === c.teacherId);
        const mine = p.cls?.id === c.id;
        const at = mine ? p.time : prefs.positions[c.id]?.[0] || 0;
        const length = (mine && p.duration) || c.durationSec;
        return (
          <div className="cont" key={c.id}>
            <div className="cont-top"><Avatar t={t} size={40} /><b>{c.title}</b><button className="cont-x" onClick={() => forget(c)} aria-label={'Remove ' + c.title + ' from Continue listening'}><IX size={16} /></button></div>
            <div className="cont-foot"><span><small>{t?.name}</small><b>{length > at ? `${minutes(length - at)} left` : ''}</b></span><button className="cont-play" onClick={() => p.toggle(c)} aria-label={(mine && p.playing ? 'Pause ' : 'Resume ') + c.title}>{mine && p.playing ? '❚❚' : <IPlay size={20} />}</button></div>
            <div className="cont-bar"><i style={{ width: `${length ? Math.min(100, (at / length) * 100) : 0}%` }} /></div>
          </div>
        );
      })}
    </div>
  </>;
}

export function HomeList({ data }: { data: AppData }) {
  const prefs = usePrefs();
  const f = useFilters();
  const base = useMemo(() => data.classes.filter((c) => !prefs.hidden.includes(c.teacherId)), [data.classes, prefs.hidden]);
  const list = useMemo(() => applyFilters(base, f, prefs), [base, f, prefs]);
  const docs = useMemo(() => filterDocs(data.docs || [], f, prefs), [data.docs, f, prefs]);
  const key = JSON.stringify(f);
  const [n, setN] = useState(() => kept('list:n:' + key, 30));
  useEffect(() => { setN(kept('list:n:' + key, 30)); }, [key]);
  useEffect(() => { keep('list:n:' + key, n); }, [key, n]);
  useKeptScroll('homelist');
  const teacher = useMemo(() => { const m = new Map(data.teachers.map((t) => [t.id, t])); return (id: string) => m.get(id); }, [data.teachers]);
  const count = activeCount(f);
  return (
    <div className="page homelist">
      <h1 className="sr-only">Kol SCA: Torah classes from the Sephardic Community Alliance</h1>
      <Brand />
      <a className="search as-link" href="#/explore"><ISearch size={20} /><span>Search or ask a question</span></a>
      <FilterBar data={data} base={base} reading={docs.length} />
      <ContinueRow data={data} />
      <div className="label">{f.format === 'reading' ? 'TO READ' : f.sort === 'short' ? 'SHORTEST FIRST' : f.sort === 'long' ? 'LONGEST FIRST' : 'NEWEST'}{count > 0 && f.format !== 'reading' ? ` · ${list.length.toLocaleString()} ${list.length === 1 ? 'CLASS' : 'CLASSES'}` : ''}</div>
      <div className="rows">{list.slice(0, n).map((c) => <ClassRow key={c.id} c={c} teacher={teacher(c.teacherId)} brief={false} />)}</div>
      {list.length > n && <button className="btn wide ghost" onClick={() => setN(n + 40)}>Show more</button>}
      {f.format === 'reading' && <div className="rows">{docs.slice(0, n).map((d) => <DocRow key={d.id} d={d} teacher={teacher(d.teacherId)} />)}</div>}
      {f.format === 'reading' && docs.length > n && <button className="btn wide ghost" onClick={() => setN(n + 40)}>Show more</button>}
      {f.format === 'reading' && docs.length === 0 && <div className="none-found" role="status"><h2>Nothing to read from the teachers you follow.</h2><button className="btn small" onClick={() => setFilters({ show: [] })}>Show all written pieces</button></div>}
      {f.format !== 'reading' && list.length === 0 && (data.older
        ? <SkeletonRows n={4} label="Loading classes" />
        : <div className="none-found" role="status"><h2>No classes match your current filters.</h2><button className="btn small" onClick={() => setFilters(NONE)}>Clear filters</button></div>)}
      {!!data.older && list.length > 0 && <p className="muted small">Still loading older classes…</p>}
    </div>
  );
}
