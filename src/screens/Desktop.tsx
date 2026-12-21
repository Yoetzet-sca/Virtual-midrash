// The computer layout: a menu down the left, classes to browse in the middle, and one player bar along the bottom.
// Phones and upright tablets keep the swiping feed; this takes over on a window about 900px wide or more.
import { openShare } from '../share';
import { NONE, TODAY, activeChips, activeCount, applyFilters, setFilters, todays, useFilters } from '../filters';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, ClassItem, Teacher } from '../types';
import { usePrefs, setPrefs, toggleIn, learn, markHeard } from '../store';
import { usePlayer } from '../player';
import { Avatar, Badge, erubLabel, go } from '../ui';
import { classShare, clock, matchesTopic, minutes, newFromFollowed, rank, shareLink, sized, when, findClasses, classesNaming, perashaNow, embedSrc } from '../util';
import { matches } from '../search';
import { ICal, IHeart, IHome, IPause, IPeople, IPlay, ISave, ISaved, ISearch, IShare, IInfo, IGift } from '../icons';
import { kept, keep, useKeptScroll } from '../keep';
import { SpotifyPlayer } from '../spotify';
import { Embed, KolActs, NoneFound, SkeletonRows, SkeletonTiles, Trouble, Tube, retryOlder, tubeLink } from '../states';

export function useWide() {
  const q = '(min-width: 900px)';
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return wide;
}

const MENU = [
  { id: '', label: 'Home', icon: IHome },
  { id: 'explore', label: 'Search & teachers', icon: ISearch },
  { id: 'saved', label: 'My Classes', icon: ISaved },
  { id: 'week', label: 'This week', icon: ICal },
  { id: 'resources', label: 'Community resources', icon: IPeople },
  { id: 'give', label: 'Give', icon: IGift },
];

export function Sidebar({ data, tab }: { data: AppData; tab: string }) {
  const prefs = usePrefs();
  const fresh = newFromFollowed(data, prefs).length;
  const erubUp = data.erub.filter((e) => e.fresh && erubLabel(e).good);
  const followed = data.teachers.filter((t) => prefs.following.includes(t.id));
  return (
    <aside className="d-side">
      <a className="d-brand" href="#/"><span className="mark sca"><img src="./brand/sca-icon-white.png" alt="" /></span><span><strong>Kol SCA</strong><small>Sephardic Community Alliance</small></span></a>
      <nav className="d-menu" aria-label="Main">
        {MENU.map((m) => (
          <a key={m.id} href={'#/' + m.id} className={m.id === tab ? 'on' : ''} aria-current={m.id === tab ? 'page' : undefined}>
            <m.icon size={20} />{m.label}{m.id === 'saved' && fresh > 0 && <span className="d-count">{fresh > 9 ? '9+' : fresh}</span>}
          </a>
        ))}
      </nav>
      {followed.length > 0 && <>
        <div className="label d-side-label">FOLLOWING</div>
        <div className="d-follows">{followed.map((t) => <a key={t.id} href={'#/teacher/' + t.id}><Avatar t={t} size={30} /><span>{t.name}</span></a>)}</div>
      </>}
      <span className="grow" />
      {erubUp.length > 0 && <a className="erub-pill d-erub" href="#/week"><span className="dot good" />ERUB {erubUp.length === data.erub.length ? 'UP' : erubUp[0].short.toUpperCase() + ' UP'}</a>}
      <a className="muted tiny" href="#/privacy">Privacy</a>
    </aside>
  );
}

// A row that runs off to the right (the circles, the chips). A mouse has no sideways swipe, so the row gets arrow
// buttons at its ends, and turning the wheel over it moves it sideways.
function Scroller({ className, children }: { className: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ left: false, right: false });
  // Only a real change is stored: storing a fresh object on every pass made this redraw itself without end.
  const check = () => { const el = box.current; if (!el) return; const left = el.scrollLeft > 4, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4; setEnds((was) => (was.left === left && was.right === right ? was : { left, right })); };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    check();
    const ro = new ResizeObserver(check); ro.observe(el);
    const wheel = (e: WheelEvent) => { if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return; const before = el.scrollLeft; el.scrollLeft += e.deltaY; if (el.scrollLeft !== before) e.preventDefault(); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', wheel); };
  });
  const move = (dir: number) => box.current?.scrollBy({ left: dir * box.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <div className="d-scroller">
      {ends.left && <button className="d-arrow left" onClick={() => move(-1)} aria-label="Scroll back">‹</button>}
      <div ref={box} className={className} onScroll={check}>{children}</div>
      {ends.right && <button className="d-arrow right" onClick={() => move(1)} aria-label="Scroll on">›</button>}
    </div>
  );
}

// One class as a tile. The picture plays it (or opens a video); the title opens everything about it.
function Tile({ c, t }: { c: ClassItem; t?: Teacher }) {
  const p = usePlayer();
  const prefs = usePrefs();
  const mine = p.cls?.id === c.id;
  const playing = mine && p.playing;
  const isVideo = c.kind === 'video' || !!c.spotify;
  const open = '#/class/' + encodeURIComponent(c.id);
  const at = prefs.positions[c.id]?.[0];
  return (
    <article className={'d-tile' + (mine ? ' on' : '')}>
      <button className={'d-thumb' + (isVideo && c.image ? ' pic' : '')} onClick={() => (isVideo ? go(open.slice(1)) : p.toggle(c))} aria-label={(playing ? 'Pause ' : isVideo ? 'Watch ' : 'Play ') + c.title}>
        {isVideo && c.image ? <img src={sized(c.image, 500)} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <Avatar t={t} size={84} />}
        <span className="d-thumb-play">{playing ? <IPause size={22} /> : <IPlay size={22} />}</span>
        <span className="d-thumb-tags">
          {prefs.heard?.[c.id] && <span className="tag heard">✓ {isVideo ? 'WATCHED' : 'HEARD'}</span>}
          {!prefs.heard?.[c.id] && at ? <span className="tag new">CONTINUE · {clock(at)}</span> : null}
          <Badge c={c} />
        </span>
      </button>
      <a className="d-tile-title" href={open}>{c.title}</a>
      <div className="d-tile-meta"><a href={'#/teacher/' + c.teacherId}>{t?.name}</a>{[c.topic, when(c.date)].filter(Boolean).map((x) => ' · ' + x).join('')}</div>
    </article>
  );
}

function Grid({ list, teacher, step = 24, name = '' }: { list: ClassItem[]; teacher: (id: string) => Teacher | undefined; step?: number; name?: string }) {
  // How many were showing is remembered under `name`, so Back returns to the same spot in a long list.
  const [n, setN] = useState(() => kept('grid:' + name, step));
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } setN(step); }, [name, step]);
  useEffect(() => { if (name) keep('grid:' + name, n); }, [name, n]);
  return <>
    <div className="d-grid">{list.slice(0, n).map((c) => <Tile key={c.id} c={c} t={teacher(c.teacherId)} />)}</div>
    {list.length > n && <button className="btn ghost d-more" onClick={() => setN(n + step * 2)}>Show more</button>}
  </>;
}

// The same timely shortcuts the phone feed has: this week's parasha, a holiday coming up, today's daf.
function useTimely(data: AppData) {
  return useMemo(() => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const sc = data.shortcuts;
    const daf = sc?.daf[key];
    const days = sc?.holiday ? (new Date(sc.holiday.date + 'T12:00:00').getTime() - now.getTime()) / 86400000 : 99;
    const ids = (list: ClassItem[]) => new Set(list.map((c) => c.id));
    const week = perashaNow(data, now);
    return ([
      week && { id: 'wk:perasha', label: `Parasha: ${week.name}`, ids: ids(week.search.flatMap((x) => classesNaming(data, x))) },
      sc?.holiday && days <= 42 && { id: 'wk:holiday', label: sc.holiday.name, ids: ids((sc.holiday.search || [sc.holiday.name]).flatMap((x) => classesNaming(data, x))) },
      daf && { id: 'wk:daf', label: `Today’s daf: ${daf.tractate} ${daf.page}`, ids: ids(findClasses(data, `${daf.tractate} ${daf.page}`).filter((c) => matches(`${daf.tractate} ${daf.page}`, c.title))) },
    ].filter(Boolean) as { id: string; label: string; ids: Set<string> }[]).filter((x) => x.ids.size > 0);
  }, [data]);
}

// One class as a post in the middle column, the way a post sits in Instagram's feed on a computer: who posted it,
// the class itself (it plays right there), the actions under it, then the title and the summary as the caption.
function Post({ c, t, open, setOpen, covered }: { c: ClassItem; t?: Teacher; open: boolean; setOpen: (id: string) => void; covered: boolean }) {
  const p = usePlayer();
  const prefs = usePrefs();
  const [more, setMore] = useState(false);
  const [note, setNote] = useState('');
  const insta = useRef<HTMLIFrameElement>(null);
  // The summary shows two lines; "Read more" is offered only when there is more than that to read.
  const sum = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);
  useEffect(() => { const el = sum.current; if (el && !more) setClipped(el.scrollHeight > el.clientHeight + 2); }, [c.summary, more]);
  // A click inside Instagram's frame can't be seen from here, but the page losing focus to that frame can: the class
  // playing in the bar stops so the two don't talk over each other.
  useEffect(() => {
    if (!embedSrc(c)) return;
    const f = () => setTimeout(() => { if (document.activeElement === insta.current) { p.pause(); setOpen(''); } }, 0);
    addEventListener('blur', f);
    return () => removeEventListener('blur', f);
  }, [c.instagram, c.spotify, p, setOpen]);
  const mine = p.cls?.id === c.id;
  const playing = mine && p.playing;
  const isVideo = c.kind === 'video';
  const following = prefs.following.includes(c.teacherId);
  const liked = prefs.liked.includes(c.id);
  const saved = prefs.saved.includes(c.id);
  const heard = !!prefs.heard?.[c.id];
  const at = prefs.positions[c.id]?.[0];
  const link = '#/class/' + encodeURIComponent(c.id);
  const tap = () => { if (isVideo) { p.pause(); setOpen(c.id); } else { setOpen(''); p.toggle(c); } };
  const like = () => { if (!liked) learn(['t:' + c.teacherId, c.topic && 'k:' + c.topic], 3); setPrefs({ liked: toggleIn(prefs.liked, c.id) }); };
  const length = (mine && p.duration) || c.durationSec;
  return (
    <article className="d-post">
      <header className="d-post-head">
        <a href={'#/teacher/' + c.teacherId} className="d-post-who"><Avatar t={t} size={42} /><span><b>{t?.name}</b><small>{[when(c.date), c.topic].filter(Boolean).join(' · ')}</small></span></a>
        {!following && <button className="d-post-follow" onClick={() => setPrefs({ following: toggleIn(prefs.following, c.teacherId) })}>Follow</button>}
      </header>
      {/* Instagram's player only starts from a click inside its own frame, so it is on the page from the start: one click plays it. */}
      {embedSrc(c)
        ? (c.spotify ? (covered ? null : <SpotifyPlayer c={c} t={t} />) : <Embed c={c} t={t} className="d-post-media" frameRef={insta} off={covered} />)
        : isVideo && open && !covered
        ? <Tube c={c} className="d-post-media video" onEnded={() => markHeard(c.id)} />
        : (
          <button className={'d-post-media' + (isVideo && c.image ? ' video pic' : isVideo && !c.instagram ? ' video' : ' audio') + (mine ? ' on' : '')} onDoubleClick={like} onClick={tap} aria-label={(playing ? 'Pause ' : isVideo ? 'Watch ' : 'Play ') + c.title}>
            {isVideo && c.image ? <img src={sized(c.image, 500)} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <Avatar t={t} size={168} />}
            <span className="d-post-play">{playing ? <IPause size={30} /> : <IPlay size={30} />}</span>
            <span className="d-thumb-tags">
              {heard && <span className="tag heard">✓ {isVideo ? 'WATCHED' : 'HEARD'}</span>}
              {!heard && at ? <span className="tag new">CONTINUE · {clock(at)}</span> : null}
              <Badge c={c} />
            </span>
          </button>
        )}
      {mine && !isVideo && (
        <div className="d-post-line">
          <span>{clock(p.time)}</span>
          <input type="range" aria-label="Position in class" min={0} max={Math.max(1, Math.floor(length))} value={Math.floor(p.time)} onChange={(e) => p.seek(Number(e.target.value))} />
          <span>{length ? clock(length) : ''}</span>
        </div>
      )}
      {/* Beside Instagram's or Spotify's own heart and save buttons, ours are spelled out so nobody mixes them up. */}
      {embedSrc(c) ? <>
        <div className="label kol-label">IN KOL SCA</div>
        <KolActs c={c} t={t} className="pills"><a href={link}><IInfo size={20} /><span>About this class</span></a></KolActs>
      </> : <div className="d-post-acts">
        <button className={liked ? 'hot' : ''} aria-pressed={liked} aria-label={liked ? 'Liked on Kol SCA' : 'Like on Kol SCA'} title={liked ? 'Liked on Kol SCA' : 'Like on Kol SCA'} onClick={like}><IHeart size={26} fill={liked ? 'currentColor' : 'none'} /></button>
        <a href={link} aria-label="About this class" title="About this class"><IInfo size={26} /></a>
        <button aria-label="Share class" title="Share class" onClick={() => openShare(c)}><IShare size={25} /></button>
        {note && <span className="muted small">{note}</span>}
        <span className="grow" />
        <button aria-pressed={saved} aria-label={saved ? 'Saved to Kol SCA' : 'Save to Kol SCA'} title={saved ? 'Saved to Kol SCA — press to remove' : 'Save to Kol SCA, under My Classes'} onClick={() => setPrefs({ saved: toggleIn(prefs.saved, c.id) })}><ISave size={26} fill={saved ? 'currentColor' : 'none'} /></button>
      </div>}
      <div className="d-post-text">
        <h2 className="d-post-h"><a className="d-post-title" href={link}>{c.title}</a></h2>
        {c.summary && <p ref={sum} className={'d-post-sum' + (more ? ' open' : '')}><span className="ai-tag">AI summary</span>{c.summary}</p>}
        {c.summary && (clipped || more) && <button className="d-post-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Show less' : 'Read more'}</button>}
        {mine && p.error && <div className="card-error" role="alert">{p.error}</div>}
      </div>
    </article>
  );
}

// `openClass` is the class open in the window over the page, if any: its own player in the feed steps aside meanwhile.
export function DesktopHome({ data, topic, setTopic, openClass = '' }: { data: AppData; topic: string; setTopic: (t: string) => void; openClass?: string }) {
  const prefs = usePrefs();
  const timely = useTimely(data);
  const [typed, setTyped] = useState(topic.startsWith('q:') ? topic.slice(2) : '');
  const [open, setOpen] = useState(''); // the post whose video is playing; one at a time
  const [n, setN] = useState(() => kept('home:n:' + topic, 8));
  useEffect(() => { keep('home:n:' + topic, n); }, [topic, n]);
  useKeptScroll('home:' + topic);
  const box = useRef<HTMLInputElement>(null);
  const teacher = useMemo(() => { const m = new Map(data.teachers.map((t) => [t.id, t])); return (id: string) => m.get(id); }, [data.teachers]);
  // The order is worked out when the page opens (and when the archive arrives), not on every tap, so posts stay put.
  const ranked = useMemo(() => rank(data, prefs).filter((c) => !prefs.hidden.includes(c.teacherId)), [data, prefs.hidden, prefs.following.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const newest = useMemo(() => todays(ranked), [ranked]);
  const labelOf = (id: string) => (id === TODAY ? (newest.any ? 'New today' : 'Newest') : id === 'my:following' ? 'Following' : id.startsWith('q:') ? `“${id.slice(2)}”` : timely.find((x) => x.id === id)?.label || id);
  const chips = ['For You', ...(topic === TODAY ? [TODAY] : []), ...(prefs.following.length ? ['my:following'] : []), ...(topic.startsWith('q:') ? [topic] : []), ...timely.map((x) => x.id), ...data.topics];
  const filters = useFilters();
  const unfiltered = useMemo(() => {
    if (topic.startsWith('q:')) return findClasses(data, topic.slice(2)).filter((c) => !prefs.hidden.includes(c.teacherId));
    if (topic === TODAY) return newest.list;
    if (topic === 'my:following') return ranked.filter((c) => prefs.following.includes(c.teacherId)).sort((a, b) => b.date.localeCompare(a.date));
    const special = timely.find((x) => x.id === topic);
    if (special) return ranked.filter((c) => special.ids.has(c.id));
    if (topic !== 'For You') return ranked.filter((c) => matchesTopic(c.topic, topic));
    // For You: no teacher fills the feed. After two posts in a row from one teacher, the next goes further down.
    const out: ClassItem[] = []; const held: ClassItem[] = [];
    const same = (c: ClassItem) => out.length >= 2 && out[out.length - 1].teacherId === c.teacherId && out[out.length - 2].teacherId === c.teacherId;
    for (const c of ranked.slice(0, 600)) {
      if (same(c)) { held.push(c); continue; }
      out.push(c);
      for (let i = 0; i < held.length; i++) if (!same(held[i])) { out.push(held.splice(i, 1)[0]); break; }
    }
    return [...out, ...held, ...ranked.slice(600)];
  }, [data, ranked, topic, timely, prefs.hidden, prefs.following]);
  // Filters chosen in Explore (Audio only, Under 5 min, a sort…) carry over here and stay on show, so "Swipe through
  // all N" opens those same N.
  const filtering = activeCount(filters) > 0 || filters.sort !== 'recent';
  const list = useMemo(() => (filtering ? applyFilters(unfiltered, filters, prefs) : unfiltered), [unfiltered, filters, filtering, prefs.following, prefs.saved, prefs.heard, prefs.positions]); // eslint-disable-line react-hooks/exhaustive-deps
  const firstTopic = useRef(topic);
  useEffect(() => { if (firstTopic.current === topic) { firstTopic.current = '\u0000'; return; } setN(8); setOpen(''); }, [topic]);
  // More posts arrive as the bottom comes into view.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setN((x) => x + 8), { rootMargin: '900px' });
    io.observe(el);
    return () => io.disconnect();
  }, [list]);

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const dedication = data.schedule.notices.find((x) => x.date === todayKey && x.dedication)?.dedication;
  // The row of circles along the top: teachers in the order they last posted, the ones you follow first.
  const people = useMemo(() => {
    const seen = new Set<string>(); const out: { t: Teacher; fresh: boolean }[] = [];
    for (const c of data.classes) { if (seen.has(c.teacherId)) continue; seen.add(c.teacherId); const t = teacher(c.teacherId); if (t && t.id !== 'sca' && !prefs.hidden.includes(t.id)) out.push({ t, fresh: Date.now() - new Date(c.date).getTime() < 3 * 86400000 }); if (out.length >= 40) break; }
    return out.sort((a, b) => Number(prefs.following.includes(b.t.id)) - Number(prefs.following.includes(a.t.id))).slice(0, 24);
  }, [data.classes, teacher, prefs.hidden, prefs.following]);
  const suggested = people.filter((x) => !prefs.following.includes(x.t.id)).slice(0, 6);
  const going = Object.entries(prefs.positions).sort((a, b) => b[1][1] - a[1][1]).map(([id]) => data.classes.find((c) => c.id === id)).filter(Boolean).slice(0, 3) as ClassItem[];
  const searching = topic.startsWith('q:');

  return (
    <div className="d-home">
      <div className="d-feed">
        <h1 className="sr-only">Kol SCA: Torah classes from the Sephardic Community Alliance</h1>
        <form className="d-search" role="search" onSubmit={(e) => { e.preventDefault(); const q = typed.trim(); setTopic(q ? 'q:' + q : 'For You'); }}>
          <ISearch size={20} />
          <input ref={box} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search classes, teachers, topics…" aria-label="Search classes" />
          {typed && <button type="button" className="textlink" onClick={() => { setTyped(''); if (searching) setTopic('For You'); }}>Clear</button>}
        </form>
        <Scroller className="d-stories">{people.map(({ t, fresh }) => <a key={t.id} href={'#/teacher/' + t.id} className={fresh ? 'fresh' : ''} aria-label={t.name + (fresh ? ', posted recently' : '')}><span className="d-ring"><Avatar t={t} size={66} /></span><span>{t.name.replace(/^(Rabbi Dr\.|Rabbi|Mrs\.|Mr\.|Ms\.|Dr\.) /, '')}</span></a>)}</Scroller>
        <Scroller className="chips scroll d-chips">{chips.map((t) => <button key={t} className={'chip' + (t === topic ? ' on' : '')} aria-pressed={t === topic} onClick={() => { setTopic(t); if (!t.startsWith('q:')) setTyped(''); }}>{labelOf(t)}</button>)}</Scroller>
        {filtering && <div className="chips wrap d-filters" role="group" aria-label="Filters that are on">
          {activeChips(filters).map((x) => <button key={x.label} className="chip on small" onClick={() => setFilters(x.off)} aria-label={`Remove filter: ${x.label}`}>{x.label} ×</button>)}
          {filters.sort !== 'recent' && <button className="chip on small" onClick={() => setFilters({ sort: 'recent' })} aria-label="Remove sorting">{filters.sort === 'short' ? 'Shortest first' : 'Longest first'} ×</button>}
          <button className="textlink" onClick={() => setFilters(NONE)}>Clear all</button>
        </div>}
        {/* Three states, never two at once: still looking (the older classes are on their way), found, or nothing found. */}
        {topic !== 'For You' && <h2 className="d-h">{labelOf(topic)}<small> · {data.older ? (list.length ? `${list.length.toLocaleString()} so far, still looking…` : 'looking…') : `${list.length.toLocaleString()} ${list.length === 1 ? 'class' : 'classes'}`}</small></h2>}
        {topic === TODAY && !newest.any && <p className="muted">No new recordings today — here are the newest.</p>}
        {data.olderFailed && topic !== 'For You' && <Trouble text={list.length ? 'The older classes did not load, so some may be missing here.' : 'The older classes did not load, so this could not finish.'} onRetry={retryOlder} />}
        {list.length === 0 && !data.older && !data.olderFailed && (searching
          ? <NoneFound query={topic.slice(2)} onClear={() => { setTyped(''); setTopic('For You'); }} onEdit={() => { box.current?.focus(); box.current?.select(); }} />
          : <p className="muted">{topic === 'my:following' ? 'You are not following anyone yet. Open a teacher and press Follow.' : `Nothing for ${labelOf(topic)} right now.`}</p>)}
        {searching
          ? <>
            <Grid list={list} teacher={teacher} name={topic} />
            {!!data.older && <SkeletonTiles n={list.length ? 3 : 6} label={`Searching for ${topic.slice(2)}`} />}
          </>
          : <>
            {list.slice(0, n).map((c) => <Post key={c.id} c={c} t={teacher(c.teacherId)} open={open === c.id} setOpen={setOpen} covered={openClass === c.id} />)}
            {list.length > n && <div ref={end} className="d-end" />}
            {list.length === 0 && !!data.older && topic !== 'my:following' && <SkeletonRows n={4} label="Loading classes" />}
          </>}
      </div>
      <aside className="d-rail">
        {dedication && <a className="ded d-ded" href="#/give"><span>Today’s learning is dedicated</span><b>{dedication}</b></a>}
        {going.length > 0 && <section>
          <h2 className="d-rail-h">Pick up where you left off</h2>
          {going.map((c) => <a key={c.id} className="d-rail-row" href={'#/class/' + encodeURIComponent(c.id)}><Avatar t={teacher(c.teacherId)} size={40} /><span><b>{c.title}</b><small>{teacher(c.teacherId)?.name} · at {clock(prefs.positions[c.id][0])}</small></span></a>)}
        </section>}
        {suggested.length > 0 && <section>
          <div className="d-rail-h spread"><h2>Teachers to follow</h2><a href="#/explore">See all</a></div>
          {suggested.map(({ t }) => <div key={t.id} className="d-rail-row"><a href={'#/teacher/' + t.id} tabIndex={-1} aria-hidden="true"><Avatar t={t} size={40} /></a><a href={'#/teacher/' + t.id}><b>{t.name}</b><small>{t.title ? t.title.split(' · ')[0] : 'Posted recently'}</small></a><button className="d-post-follow" onClick={() => setPrefs({ following: toggleIn(prefs.following, t.id) })}>Follow</button></div>)}
        </section>}
        <p className="muted tiny">Kol SCA · Sephardic Community Alliance · <a href="#/give">Give</a> · <a href="#/privacy">Privacy</a></p>
      </aside>
    </div>
  );
}

// Everything about one class, opened over the page: the video itself, the summary, its parts, and what to do with it.
export function ClassPanel({ data, id, onClose }: { data: AppData; id: string; onClose: () => void }) {
  const p = usePlayer();
  const prefs = usePrefs();
  const [note, setNote] = useState('');
  const c = data.classes.find((x) => x.id === id);
  const isTube = !!c?.youtubeId;
  // A video takes over from whatever was playing in the bar. When YouTube says it reached the end, it counts as watched.
  useEffect(() => { if (c && (c.kind === 'video' || c.spotify)) p.pause(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  // Picking another class under "More from…" shows it from the top, not from where the last one was scrolled to.
  const back = useRef<HTMLDivElement>(null);
  useEffect(() => { back.current?.scrollTo({ top: 0 }); }, [id]);
  if (!c) return (
    <div className="d-back" onClick={onClose}><div className="d-panel" role="dialog" onClick={(e) => e.stopPropagation()}>
      <h2>{data.older ? 'Finding that class…' : 'That class is no longer here'}</h2>
      {!data.older && <p className="muted">The teacher may have removed it.</p>}
      <button className="btn ghost" onClick={onClose}>Close</button>
    </div></div>
  );
  const t = data.teachers.find((x) => x.id === c.teacherId);
  const mine = p.cls?.id === c.id;
  const following = prefs.following.includes(c.teacherId);
  const liked = prefs.liked.includes(c.id);
  const saved = prefs.saved.includes(c.id);
  const heard = !!prefs.heard?.[c.id];
  const more = data.classes.filter((x) => x.teacherId === c.teacherId && x.id !== c.id).slice(0, 6);
  const word = c.kind === 'video' ? 'watched' : 'heard';
  return (
    <div className="d-back" ref={back} onClick={onClose}>
      <div className={'d-panel' + (c.instagram ? ' narrow' : '')} role="dialog" aria-label={c.title} onClick={(e) => e.stopPropagation()}>
        {/* The close button has a bar of its own, so it never sits on top of YouTube's or Spotify's own controls. */}
        <div className="d-panel-top"><span>{t?.name}</span><button className="d-x" onClick={onClose} aria-label="Close">×</button></div>
        {isTube && <Tube key={c.id} c={c} className="d-video" onEnded={() => markHeard(id)} />}
        {c.spotify && <SpotifyPlayer key={c.id} c={c} t={t} className="in-panel" />}
        {c.instagram && <Embed key={c.id} c={c} t={t} className="d-insta" tall />}
        <div className="d-panel-body">
          <div className="tags">
            {heard && <span className="tag heard">✓ {word.toUpperCase()}</span>}
            <Badge c={c} />
            {c.film && <span className="tag">SOUND ONLY</span>}
            {c.topic && <span className="tag">{c.topic.toUpperCase()}</span>}
          </div>
          <h2>{c.title}</h2>
          <div className="d-by">
            <a href={'#/teacher/' + c.teacherId} className="d-by-who"><Avatar t={t} size={44} /><span><b>{t?.name}</b><small>Uploaded {new Date(c.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</small></span></a>
            <button className={'follow' + (following ? ' on' : '')} aria-pressed={following} onClick={() => setPrefs({ following: toggleIn(prefs.following, c.teacherId) })}>{following ? 'Following' : '+ Follow'}</button>
          </div>
          <div className="d-acts">
            {c.kind === 'audio' && !c.spotify && <button className="btn" onClick={() => p.toggle(c)}>{mine && p.playing ? <><IPause size={18} /> Pause</> : <><IPlay size={18} /> {prefs.positions[c.id] && !mine ? 'Continue' : 'Play'}</>}</button>}
            <button className={'d-act' + (liked ? ' hot' : '')} aria-pressed={liked} onClick={() => { if (!liked) learn(['t:' + c.teacherId, c.topic && 'k:' + c.topic], 3); setPrefs({ liked: toggleIn(prefs.liked, c.id) }); }}><IHeart size={20} fill={liked ? 'currentColor' : 'none'} />{liked ? 'Liked' : 'Like'} on Kol SCA</button>
            <button className="d-act" aria-pressed={saved} title="Find it later under My Classes" onClick={() => setPrefs({ saved: toggleIn(prefs.saved, c.id) })}><ISave size={20} fill={saved ? 'currentColor' : 'none'} />{saved ? 'Saved' : 'Save'} to Kol SCA</button>
            <button className="d-act" onClick={() => openShare(c)}><IShare size={20} />{note || 'Share class'}</button>
            <button className={'d-act' + (heard ? ' done' : '')} aria-pressed={heard} onClick={() => markHeard(c.id, !heard)}>{heard ? `✓ ${word[0].toUpperCase() + word.slice(1)} · clear` : `Mark as ${word}`}</button>
            {(c.instagram || c.spotify || isTube) && <a className="d-act" href={isTube ? tubeLink(c.youtubeId!) : c.link} target="_blank" rel="noreferrer">Open in {c.spotify ? 'Spotify' : c.instagram ? 'Instagram' : 'YouTube'}</a>}
          </div>
          {mine && p.error && <div className="card-error" role="alert">{p.error}</div>}
          {c.summary && <p className="answer-sum flush"><span className="ai-tag">AI summary</span> {c.summary}</p>}
          {c.kind === 'audio' && (c.chapters || []).length > 0 && <>
            <div className="label">JUMP TO A PART</div>
            <div className="d-parts">{c.chapters!.map(([at, title]) => <button key={at} className="part" onClick={() => p.play(c, at)}><IPlay size={12} /><b>{clock(at)}</b><span>{title}</span></button>)}</div>
          </>}
          {more.length > 0 && <>
            <div className="label">MORE FROM {t?.name.toUpperCase()}</div>
            <div className="d-morelist">{more.map((x) => <a key={x.id} href={'#/class/' + encodeURIComponent(x.id)}><b>{x.title}</b><span className="muted small">{[x.kind === 'video' ? 'Video' : '', x.topic, when(x.date), minutes(x.durationSec)].filter(Boolean).join(' · ')}</span></a>)}</div>
          </>}
        </div>
      </div>
    </div>
  );
}

// The bar along the bottom: whatever is playing, wherever you are in the app.
export function PlayerBar({ data }: { data: AppData }) {
  const p = usePlayer();
  const prefs = usePrefs();
  // The space bar plays and pauses, as it does everywhere else on a computer.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== 'Space' || !p.cls || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName) || el.isContentEditable) return;
      e.preventDefault(); p.toggle(p.cls);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [p]);
  // The quick speeds open from the speed itself; − and + still move a tenth at a time.
  const [speeds, setSpeeds] = useState(false);
  useEffect(() => { const shut = () => setSpeeds(false); addEventListener('hashchange', shut); return () => removeEventListener('hashchange', shut); }, []); // the speed menu does not follow you to another page
  useEffect(() => {
    if (!speeds) return;
    const away = (e: Event) => { if (!(e.target as HTMLElement).closest?.('.d-speed')) setSpeeds(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSpeeds(false);
    addEventListener('pointerdown', away); addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc); };
  }, [speeds]);
  const c = p.cls;
  if (!c) return null; // nothing loaded: no bar, so it never sits empty under a YouTube or Spotify window
  const t = data.teachers.find((x) => x.id === c.teacherId);
  const liked = prefs.liked.includes(c.id);
  const saved = prefs.saved.includes(c.id);
  const length = p.duration || c.durationSec;
  return (
    <footer className="d-bar">
      <a className="d-bar-what" href={'#/class/' + encodeURIComponent(c.id)}><Avatar t={t} size={48} /><span><b>{c.title}</b><small>{t?.name}</small></span></a>
      <div className="d-bar-mid">
        <div className="d-bar-btns">
          <button onClick={() => p.skip(-15)} aria-label="Back 15 seconds">−15</button>
          <button className="d-bar-play" onClick={() => p.toggle(c)} aria-label={p.playing ? 'Pause' : 'Play'}>{p.playing ? <IPause size={22} /> : <IPlay size={22} />}</button>
          <button onClick={() => p.skip(30)} aria-label="Forward 30 seconds">+30</button>
        </div>
        <div className="d-bar-line">
          <span>{clock(p.time)}</span>
          <input type="range" aria-label="Position in class" min={0} max={Math.max(1, Math.floor(length))} value={Math.floor(p.time)} onChange={(e) => p.seek(Number(e.target.value))} />
          <span>{length ? clock(length) : ''}</span>
        </div>
      </div>
      <div className="d-bar-side">
        <span className="d-speed" role="group" aria-label="Speed">
          <button onClick={() => p.setSpeed(p.rate - 0.1)} disabled={p.rate <= 0.5} aria-label="Slower">−</button>
          <button className="d-speed-now" aria-haspopup="true" aria-expanded={speeds} aria-label={`Speed ${p.rate} times. Pick a speed.`} title="Pick a speed" onClick={() => setSpeeds(!speeds)}>{p.rate}×</button>
          <button onClick={() => p.setSpeed(p.rate + 0.1)} disabled={p.rate >= 3} aria-label="Faster">+</button>
          {speeds && <span className="d-speed-menu" role="group" aria-label="Quick speeds">
            {[0.75, 1, 1.25, 1.5, 1.75, 2].map((x) => <button key={x} className={'chip' + (Math.abs(p.rate - x) < 0.01 ? ' on' : '')} aria-pressed={Math.abs(p.rate - x) < 0.01} onClick={() => { p.setSpeed(x); setSpeeds(false); }}>{x}×</button>)}
          </span>}
        </span>
        <button className={liked ? 'hot' : ''} aria-pressed={liked} aria-label={liked ? 'Liked on Kol SCA' : 'Like on Kol SCA'} title={liked ? 'Liked on Kol SCA' : 'Like on Kol SCA'} onClick={() => { if (!liked) learn(['t:' + c.teacherId, c.topic && 'k:' + c.topic], 3); setPrefs({ liked: toggleIn(prefs.liked, c.id) }); }}><IHeart size={20} fill={liked ? 'currentColor' : 'none'} /></button>
        <button aria-pressed={saved} aria-label={saved ? 'Saved to Kol SCA' : 'Save to Kol SCA'} title={saved ? 'Saved to Kol SCA — press to remove' : 'Save to Kol SCA, under My Classes'} onClick={() => setPrefs({ saved: toggleIn(prefs.saved, c.id) })}><ISave size={20} fill={saved ? 'currentColor' : 'none'} /></button>
        <a href={'#/class/' + encodeURIComponent(c.id)} aria-label="About this class" title="About this class"><IInfo size={20} /></a>
        <button className="d-bar-x" onClick={p.stop} aria-label="Close the player" title="Close the player">×</button>
      </div>
      {p.error && <div className="d-bar-error" role="alert">{p.error}</div>}
    </footer>
  );
}
