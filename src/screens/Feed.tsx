import { openShare } from '../share';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, ClassItem } from '../types';
import { usePrefs, getPrefs, setPrefs, toggleIn, learn, markHeard, useSharedMoment } from '../store';
import { usePlayer } from '../player';
import { Avatar, Badge, erubLabel, go } from '../ui';
import { SpotifyPlayer, pauseSpotify, startSpotify } from '../spotify';
import { NONE, TODAY, activeCount, applyFilters, continuing, setFilters, todays, useFilters } from '../filters';
import { IX } from '../icons';
import { ViewToggle } from './Home';
import { IWave } from '../icons';
import { classShare, clock, initials, matchesTopic, minutes, newFromFollowed, rank, shareLink, daysAgo, sized, findClasses, classesNaming, perashaNow, embedSrc, undated } from '../util';
import { matches, sameAsSearch } from '../search';
import { IHeart, IPause, IPlay, ISave, ISaved, ISearch, IShare, IInfo } from '../icons';
import { Embed, KolActs, Trouble, retryOlder, tubeLink, tubeSrc, useTube } from '../states';

export function Feed({ data, startId: linkId, topic, setTopic }: { data: AppData; startId?: string; topic: string; setTopic: (t: string) => void }) {
  const prefs = usePrefs();
  const p = usePlayer();
  // With no class asked for, open on the class this person was last in the middle of.
  const [resumeId] = useState(() => { const p = getPrefs(); return Object.entries(p.positions).filter((e) => !p.heard?.[e[0]]).sort((a, b) => b[1][1] - a[1][1])[0]?.[0]; });
  const startId = linkId ?? (data.classes.some((c) => c.id === resumeId) ? resumeId : undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState('');
  const [toast, setToast] = useState('');
  // Audio only is the one filter the swiping feed uses: for driving, every card is something that just plays.
  const filters = useFilters();
  const audioOnly = filters.format === 'audio';
  const others = activeCount(filters) - (audioOnly ? 1 : 0); // filters chosen in the list or in search, beyond Audio only
  const [video, setVideo] = useState(''); // the class whose YouTube player is open
  const videoNow = useRef(''); videoNow.current = video;
  const [insta, setInsta] = useState(''); // the class whose Instagram player is open
  const [videoPaused, setVideoPaused] = useState(false);
  // Whether the open video has loaded, is playing, or has stalled (see useTube).
  // The video on screen has its YouTube player got ready quietly behind the picture, so that the tap on Play can start
  // it there and then. (iPhones only let a video start as part of a tap; a player that is still loading when the tap
  // lands does not start, which used to mean tapping two or three times.)
  const [warm, setWarm] = useState('');
  const [warmSp, setWarmSp] = useState(''); // the same for a Spotify class on screen
  const tube = useTube(video || warm, undefined, !!video);
  const asked = useRef(false); // Play was sent to the player as part of the tap
  const frame = tube.frame;
  // YouTube's player takes play/pause commands as messages, and reports its state back the same way.
  const tellVideo = (func: string, args: unknown[] = []) => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  // Where the open video is, as YouTube's player reports it, so videos get the same bar as audio classes.
  const [vTime, setVTime] = useState(0);
  const [vDur, setVDur] = useState(0);
  const [vRate, setVRate] = useState(1);
  const vSeek = (to: number) => { const s = Math.max(0, vDur ? Math.min(vDur - 1, to) : to); setVTime(s); tellVideo('seekTo', [s, true]); };
  // YouTube only plays at quarter steps (1, 1.25, 1.5…), so videos move by 0.25 where audio classes move by 0.1.
  const vSetRate = (n: number) => { const next = Math.max(0.5, Math.min(2, Math.round(n * 4) / 4)); setVRate(next); tellVideo('setPlaybackRate', [next]); };
  const [speed, setSpeedOpen] = useState<'' | 'audio' | 'video'>(''); // the speed picker, and which player it is for
  const toggleVideo = () => { tellVideo(videoPaused ? 'playVideo' : 'pauseVideo'); setVideoPaused(!videoPaused); };
  // A video opened before its player was ready is started as soon as the player arrives. If the phone refuses (no tap
  // behind it), the play sign comes back so the next tap starts it.
  useEffect(() => {
    if (!video || tube.phase === 'wait' || tube.phase === 'play' || tube.phase === 'error') return;
    if (!asked.current) { asked.current = true; tellVideo('playVideo'); }
    const t = setTimeout(() => setVideoPaused(true), 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, tube.phase, tube.n]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin) || typeof e.data !== 'string') return;
      try {
        const info = JSON.parse(e.data)?.info;
        if (typeof info?.currentTime === 'number') setVTime(info.currentTime);
        if (typeof info?.duration === 'number' && info.duration > 0) setVDur(info.duration);
        if (typeof info?.playbackRate === 'number') setVRate(info.playbackRate);
        const state = info?.playerState;
        if (state === 1) setVideoPaused(false); // playing
        if (state === 0 && videoNow.current) markHeard(videoNow.current); // the video played to its end
        if (state === 2 || state === 0) setVideoPaused(true); // paused or ended (e.g. from YouTube's own controls)
      } catch { /* not a player message */ }
    };
    addEventListener('message', onMessage);
    return () => removeEventListener('message', onMessage);
  }, []);

  // The order is fixed when the feed opens so cards don't jump around while someone is swiping.
  const settled = useRef<{ startId?: string; list: ClassItem[] }>();
  const order = useMemo(() => {
    const ranked = rank(data, prefs);
    const first = startId ? ranked.find((c) => c.id === startId) : undefined;
    let list = first ? [first, ...ranked.filter((c) => c.id !== startId)] : ranked;
    // When the older classes arrive a moment after opening, they go after the cards already there.
    const was = settled.current;
    if (was && was.startId === startId && was.list.length < list.length) { const had = new Set(was.list.map((c) => c.id)); list = [...was.list, ...list.filter((c) => !had.has(c.id))]; }
    settled.current = { startId, list };
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, startId]);
  // Timely filters beside the topics: this week's perasha, a holiday coming within six weeks, and today's daf.
  // They look through every year's classes by title, however the teacher spelled it.
  const timely = useMemo(() => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const sc = data.shortcuts;
    const daf = sc?.daf[key];
    const days = sc?.holiday ? (new Date(sc.holiday.date + 'T12:00:00').getTime() - now.getTime()) / 86400000 : 99;
    const ids = (list: ClassItem[]) => new Set(list.map((c) => c.id));
    const week = perashaNow(data, now);
    return ([
      week && { id: 'wk:perasha', label: `Perasha: ${week.name}`, ids: ids(week.search.flatMap((n) => classesNaming(data, n))) },
      sc?.holiday && days <= 42 && { id: 'wk:holiday', label: sc.holiday.name, ids: ids((sc.holiday.search || [sc.holiday.name]).flatMap((n) => classesNaming(data, n))) },
      daf && { id: 'wk:daf', label: `Today’s daf: ${daf.tractate} ${daf.page}`, ids: ids(findClasses(data, `${daf.tractate} ${daf.page}`).filter((c) => matches(`${daf.tractate} ${daf.page}`, c.title))) },
    ].filter(Boolean) as { id: string; label: string; ids: Set<string> }[]).filter((x) => x.ids.size > 0); // no chip that leads nowhere
  }, [data]);
  const newToday = useMemo(() => todays(order).any, [order]);
  useEffect(() => { if (topic === TODAY && !newToday) { setToast('No new recordings today — here are the newest'); const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); } }, [topic, newToday]);
  // A search from Explore can be opened in the feed too: its chip is 'q:' followed by what was searched.
  // A link to a moment in a class ("?t=44"): that class's card offers to play from there.
  const sharedAt = useSharedMoment(startId || '');
  const moment = (id: string) => (id === startId ? sharedAt : 0);
  const labelOf = (id: string) => (id === TODAY ? (newToday ? 'New today' : 'Newest') : id === 'my:following' ? 'Following' : id.startsWith('q:') ? `“${id.slice(2)}”` : timely.find((x) => x.id === id)?.label || id);
  // Hidden teachers stay out of the feed, unless someone opens one of their classes directly.
  const cards = useMemo(() => {
    const direct = startId ? order.find((c) => c.id === startId)?.teacherId : undefined;
    // The filters chosen in the list or in search carry into the feed, so swiping through a filtered search stays filtered.
    const visible = order.filter((c) => !prefs.hidden.includes(c.teacherId) || c.teacherId === direct);
    const pass = activeCount(filters) ? new Set(applyFilters(visible, filters, prefs).map((c) => c.id)) : null;
    const shown = pass ? visible.filter((c) => pass.has(c.id) || c.id === startId) : visible;
    // A search opened from Explore keeps the order it had there (the chosen sort, or newest first).
    if (topic.startsWith('q:')) { const ok = new Set(shown.map((c) => c.id)); const hits = findClasses(data, topic.slice(2)).filter((c) => ok.has(c.id)); return filters.sort === 'recent' ? hits : applyFilters(hits, { ...NONE, sort: filters.sort }, prefs); }
    if (topic === TODAY) return todays(shown).list;
    if (topic === 'my:following') return shown.filter((c) => prefs.following.includes(c.teacherId)); // only the teachers this person follows
    const special = timely.find((x) => x.id === topic);
    if (special) return shown.filter((c) => special.ids.has(c.id));
    return topic === 'For You' ? shown : shown.filter((c) => matchesTopic(c.topic, topic));
  }, [order, topic, prefs.hidden, prefs.following, startId, timely, filters, prefs.saved, prefs.heard, prefs.positions]);

  // Press and hold Follow to hide a teacher from the feed.
  const [hideAsk, setHideAsk] = useState('');
  const [about, setAbout] = useState(''); // the class whose AI summary and parts are open
  const hold = useRef<{ timer?: number; fired?: boolean }>({});
  const holdStart = (teacherId: string) => { hold.current.fired = false; hold.current.timer = window.setTimeout(() => { hold.current.fired = true; setHideAsk(teacherId); }, 550); };
  const holdEnd = () => window.clearTimeout(hold.current.timer);
  const hide = (teacherId: string) => {
    setPrefs({ hidden: [...prefs.hidden.filter((x) => x !== teacherId), teacherId], following: prefs.following.filter((x) => x !== teacherId) });
    setHideAsk('');
    scroller.current?.scrollTo({ left: 0 });
    say('Hidden from your feed');
  };
  const teacher = (id: string) => data.teachers.find((t) => t.id === id);

  // Two directions: up/down stays with one teacher (newest first); left/right moves to another teacher.
  // Teachers are ordered by how well their best class ranks for this person.
  const columns = useMemo(() => {
    const by = new Map<string, ClassItem[]>();
    for (const c of cards) { if (!by.has(c.teacherId)) by.set(c.teacherId, []); by.get(c.teacherId)!.push(c); }
    const startTeacher = startId ? cards.find((c) => c.id === startId)?.teacherId : undefined;
    return [...by.entries()].sort((a, b) => Number(b[0] === startTeacher) - Number(a[0] === startTeacher)).map(([teacherId, list]) => {
      const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date));
      // A shared link opens on that exact class.
      const first = startId ? sorted.find((c) => c.id === startId) : undefined;
      // The feed is for what is new: each teacher's column holds their newest 60. Everything older is in search, topics
      // and the teacher's page, and still opens here when someone taps or shares it.
      // A search or a set of filters opened from Explore is the exception: "Swipe through all 138" has to hold all 138.
      const most = topic.startsWith('q:') ? Infinity : others > 0 ? 300 : 60;
      return { teacherId, list: (first ? [first, ...sorted.filter((c) => c !== first)] : sorted).slice(0, most) };
    });
  }, [cards, startId, topic, others]);
  const activeCol = Math.max(0, columns.findIndex((col) => col.list.some((c) => c.id === active)));
  // Only a few cards are drawn in full at a time: the one on screen, the ones just above and below it, and the top of the
  // teachers on either side. The rest are empty placeholders of the same size. Drawing hundreds of cards with photos
  // made iPhones run out of memory and reload the page.
  const place = useRef(new Map<string, number>()); // teacher → index of the card last on screen
  columns.forEach((col) => { const i = col.list.findIndex((c) => c.id === active); if (i >= 0) place.current.set(col.teacherId, i); });

  useEffect(() => { place.current.clear(); scroller.current?.scrollTo({ left: 0 }); scroller.current?.querySelectorAll('.feed-col').forEach((el) => el.scrollTo({ top: 0 })); setActive(''); }, [topic]);
  // Coming back to a class (tapping the player bar, or a shared link): show that class, in any topic.
  const pending = useRef(startId);
  useEffect(() => { pending.current = startId; }, [startId]);
  useEffect(() => {
    if (!pending.current) return;
    // Only a class someone asked for by link pulls the feed back to For You. The class they were last in the middle of
    // must not: it used to undo a filter chosen from Explore before it could show.
    if (!cards.some((c) => c.id === pending.current)) { if (topic !== 'For You' && linkId && pending.current === linkId) setTopic('For You'); else pending.current = undefined; return; }
    pending.current = undefined;
    // Wait for the list to settle, then go to the top-left, where that class now sits.
    const id = requestAnimationFrame(() => requestAnimationFrame(() => {
      scroller.current?.scrollTo({ left: 0 });
      scroller.current?.querySelector('.feed-col')?.scrollTo({ top: 0 });
    }));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startId, columns]);

  // Which card is on screen
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setActive((e.target as HTMLElement).dataset.id || '')), { root, threshold: 0.6 });
    root.querySelectorAll('[data-id]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [columns, activeCol]);

  // Swiping moves on: if a class was playing, the next one starts; otherwise nothing plays until tapped.
  const started = useRef(0);
  const moves = useRef(0);
  useEffect(() => {
    if (active && ++moves.current === 4 && !prefs.swiped) setPrefs({ swiped: true });
    if (video && video !== active) setVideo(''); // swiping away closes the video
    if (!active || !p.cls || p.cls.id === active || !p.playing) return;
    const next = cards.find((c) => c.id === active);
    if (!next) return;
    if (Date.now() - started.current < 5000) learn(['t:' + p.cls.teacherId, p.cls.topic && 'k:' + p.cls.topic], -1); // swiped away within seconds
    if (next.kind === 'video' || !next.audioUrl) { p.pause(); return; } // videos and Spotify or Instagram classes start when tapped
    started.current = Date.now();
    p.play(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    setWarm(''); setWarmSp('');
    const c = cards.find((x) => x.id === active);
    const data_saver = (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (c && c.spotify && !c.audioUrl && !data_saver) { const t = setTimeout(() => setWarmSp(c.id), 500); return () => clearTimeout(t); }
    if (!c || c.kind !== 'video' || !c.youtubeId || (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const t = setTimeout(() => setWarm(c.id), 500); // not while swiping past
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2200); };
  const like = (c: ClassItem) => {
    if (!prefs.liked.includes(c.id)) learn(['t:' + c.teacherId, c.topic && 'k:' + c.topic], 3);
    setPrefs({ liked: toggleIn(prefs.liked, c.id) });
  };
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const erubUp = data.erub.filter((e) => e.fresh && erubLabel(e).good);
  // This week's parasha, today's daf and a coming holiday sit straight after For You, where they can be seen without
  // scrolling the row: they are what changes week to week, and were hidden off to the right.
  const topics = ['For You', ...(topic.startsWith('q:') ? [topic] : []), ...timely.filter((x) => !sameAsSearch(x.label, topic)).map((x) => x.id).sort((a, b) => WEEK_ORDER.indexOf(a) - WEEK_ORDER.indexOf(b)), ...(topic === TODAY ? [TODAY] : []), ...(prefs.following.length ? ['my:following'] : []), ...data.topics];
  const current = p.cls && p.cls.id === active ? p : null;

  return (
    <div className="feed" data-count={columns.reduce((n, col) => n + col.list.length, 0)}>
      {!prefs.coached && columns.length > 0 && <Coach onDone={() => setPrefs({ coached: true })} />}
      <div className="feed-x" ref={scroller}>
        {columns.map((col, ci) => (
          <div className="feed-col" key={col.teacherId} data-col={ci}>
            {/* Only the teacher on screen and the ones beside it are drawn in full. */}
            {Math.abs(ci - activeCol) > 1 ? <section className="card" /> : col.list.map((c, i) => {
          if (Math.abs(i - (place.current.get(col.teacherId) ?? 0)) > 1) return <section key={c.id} data-id={c.id} className="card" />;
          const t = teacher(c.teacherId);
          const mine = p.cls?.id === c.id;
          const playing = mine && p.playing;
          const img = c.image || t?.photo;
          const isVideo = c.kind === 'video' && !!c.youtubeId;
          const isInsta = !!c.instagram || !!c.spotify;
          const tap = () => {
            if (isInsta) { p.pause(); setVideo(''); setInsta(c.id); if (c.spotify) startSpotify(c.id); } // a Spotify class starts with this same tap
            else if (!isVideo) { started.current = Date.now(); p.toggle(c); }
            else if (video === c.id) toggleVideo(); // already open: the whole screen pauses and resumes it
            else {
              p.pause(); setVideoPaused(false); setVTime(0); setVDur(0); setVRate(1);
              // Ready and waiting: start it as part of this tap.
              asked.current = warm === c.id && tube.phase !== 'wait';
              if (asked.current) tellVideo('playVideo');
              setVideo(c.id);
            }
          };
          return (
            <section key={c.id} data-id={c.id} className="card">
              <div className="card-bg none" />
              {img && <img className="card-bg blur" src={sized(img, 200)} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
              <div className="card-shade" />
              <button className="card-tap" aria-label={playing ? 'Pause' : 'Play'} onClick={tap} />
              <div className="card-stage">
                <div className={'card-photo' + (isVideo ? ' video' : c.image ? ' art' : ' face')}>
                  <span>{isVideo ? '' : initials(t?.name || '')}</span>
                  {img && <img src={sized(img, 500)} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                  {isVideo && (video === c.id || warm === c.id) && <iframe key={c.id + tube.n} ref={frame} className={video !== c.id || tube.phase === 'wait' ? 'wait' : ''} tabIndex={video === c.id ? 0 : -1} aria-hidden={video !== c.id} title={c.title} src={tubeSrc(c.youtubeId!, true, false)} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen onLoad={tube.hello} />}
                  {isVideo && video === c.id
                    ? <>
                      {/* The picture stays, with a spinner, until YouTube's player has arrived. */}
                      {tube.phase === 'wait' && <span className="spin" role="status" aria-label="Loading the video" />}
                      {/* Covers the video except its bottom strip, where YouTube's own bar (seek, full screen) stays reachable. */}
                      <button className="video-tap" aria-label={videoPaused ? 'Play' : 'Pause'} onClick={tap}>{videoPaused && <span className="disc"><IPlay size={28} /></span>}</button>
                    </>
                    : <button className="card-play" aria-label={playing ? 'Pause' : 'Play'} onClick={tap}>{/* Nothing sits over the picture while a class plays: the pause sign only flashes to show the tap landed. */}<span className={'disc' + (playing ? ' flash' : '')}>{playing ? <IPause size={28} /> : <IPlay size={28} />}</span></button>}
                </div>
              </div>
              <div className="card-info">
                {/* A stalled video: the help sits here, under the video and outside its frame, in place of the labels. */}
                {isVideo && video === c.id && tube.trouble && <Trouble text="Having trouble playing this video?" onRetry={() => { setVideoPaused(false); asked.current = false; tube.retry(); }} href={tubeLink(c.youtubeId!)} where="YouTube" />}
                <div className={'tags' + (isVideo && video === c.id && tube.trouble ? ' gone' : '')}>
                  {!mine && moment(c.id) > 0 && <span className="tag new">▶ PLAY FROM {clock(moment(c.id))}</span>}
                  {!mine && moment(c.id) > 0 && (prefs.positions[c.id]?.[0] || 0) > moment(c.id) + 5 && <button className="tag own" onClick={(e) => { e.stopPropagation(); p.play(c, prefs.positions[c.id][0]); }}>Resume at {clock(prefs.positions[c.id][0])}</button>}
                  {!mine && !moment(c.id) && prefs.positions[c.id] && <span className="tag new">CONTINUE · {clock(prefs.positions[c.id][0])}</span>}
                  {prefs.heard?.[c.id] && <span className="tag heard">✓ {c.kind === 'video' ? 'WATCHED' : 'HEARD'}</span>}
                  {daysAgo(c.date) <= 0 && !prefs.heard?.[c.id] && <span className="tag new">NEW TODAY</span>}
                  <Badge c={c} />
                  {c.film && <span className="tag">SOUND ONLY</span>}
                  {c.topic && <span className="tag">{c.topic.toUpperCase()}</span>}
                </div>
                <h2 className={'card-title' + (c.title.length > 100 ? ' xlong' : c.title.length > 55 ? ' long' : '')}>{c.title}</h2>
                {c.summary && prefs.swiped && c.title.length <= 100 && !(isVideo && video === c.id && tube.trouble) && (
                  <button className={'card-sum' + (c.title.length > 55 ? ' one' : '')} onClick={() => setAbout(c.id)} aria-label="AI summary of this class. Open to read it all.">
                    {/* iPhones ignore a line limit set on a button itself, so the limit sits on this inner span. */}
                    <span className="card-sum-text"><span className="ai-tag">AI summary</span>{c.summary}</span>
                    <span className="card-sum-more" aria-hidden="true">More</span>
                  </button>
                )}
                <div className="card-by">
                  {/* When the picture above is the class's own artwork or a video, the teacher's face goes beside the name. */}
                  <a href={'#/teacher/' + c.teacherId}>{(isVideo || !!c.image) && <Avatar t={t} size={30} />}{t?.name}</a>
                  <button className={'follow' + (prefs.following.includes(c.teacherId) ? ' on' : '')} aria-pressed={prefs.following.includes(c.teacherId)}
                    onPointerDown={() => holdStart(c.teacherId)} onPointerUp={holdEnd} onPointerLeave={holdEnd} onPointerCancel={holdEnd} onContextMenu={(e) => e.preventDefault()}
                    onClick={() => { if (hold.current.fired) { hold.current.fired = false; return; } setPrefs({ following: toggleIn(prefs.following, c.teacherId) }); }}>
                    {prefs.following.includes(c.teacherId) ? 'Following' : '+ Follow'}
                  </button>
                </div>
                {!prefs.swiped && <div className="card-hint">Swipe up for more from {t?.name.split(' ').slice(-1)[0]} · sideways for another teacher · hold Follow to hide a teacher</div>}
                {mine && p.error && <div className="card-error" role="alert">{p.error}</div>}
              </div>
              {isInsta && <div className="insta-go"><button className="btn wide" onClick={tap}>{c.spotify ? 'Listen here' : 'Watch the video'}</button></div>}
              {!isVideo && !isInsta && (
                <div className={'scrub' + (mine ? '' : ' idle')}>
                  {!mine && <button className="scrub-cover" aria-label="Play" onClick={tap} />}
                  <button disabled={!mine} onClick={() => p.skip(-15)} aria-label="Back 15 seconds">−15</button>
                  <span className="scrub-time">{clock(mine ? p.time : moment(c.id) || prefs.positions[c.id]?.[0] || 0)}</span>
                  <input type="range" disabled={!mine} aria-label="Position in class" min={0} max={Math.max(1, Math.floor((mine && p.duration) || c.durationSec))} value={Math.floor(mine ? p.time : prefs.positions[c.id]?.[0] || 0)} onChange={(e) => p.seek(Number(e.target.value))} />
                  <span className="scrub-time">{clock((mine && p.duration) || c.durationSec)}</span>
                  <button disabled={!mine} onClick={() => p.skip(30)} aria-label="Forward 30 seconds">+30</button>
                  <button disabled={!mine} onClick={() => setSpeedOpen('audio')} aria-label={'Speed ' + p.rate + ' times. Change speed.'} className="rate">{p.rate}×</button>
                </div>
              )}
              {isVideo && (() => {
                // The same bar for a video. It comes alive once the video is open; before that it shows the length.
                const open = video === c.id;
                const length = (open && vDur) || c.durationSec;
                return (
                  <div className={'scrub' + (open ? '' : ' idle')}>
                    {!open && <button className="scrub-cover" aria-label="Play" onClick={tap} />}
                    <button disabled={!open} onClick={() => vSeek(vTime - 15)} aria-label="Back 15 seconds">−15</button>
                    <span className="scrub-time">{clock(open ? vTime : 0)}</span>
                    <input type="range" disabled={!open} aria-label="Position in video" min={0} max={Math.max(1, Math.floor(length))} value={Math.floor(open ? vTime : 0)} onChange={(e) => vSeek(Number(e.target.value))} />
                    <span className="scrub-time">{length ? clock(length) : ''}</span>
                    <button disabled={!open} onClick={() => vSeek(vTime + 30)} aria-label="Forward 30 seconds">+30</button>
                    <button disabled={!open} onClick={() => setSpeedOpen('video')} aria-label={'Speed ' + vRate + ' times. Change speed.'} className="rate">{open ? vRate : 1}×</button>
                  </div>
                );
              })()}
              <div className={'rail' + (isVideo || c.image ? ' no-who' : '')}>
                <a className="rail-who" href={'#/teacher/' + c.teacherId} aria-label={t?.name + ' page'}><Avatar t={t} size={52} ring /></a>
                <button onClick={() => like(c)} aria-pressed={prefs.liked.includes(c.id)} title="Like on Kol SCA" className={prefs.liked.includes(c.id) ? 'hot' : ''}>
                  <IHeart size={30} fill={prefs.liked.includes(c.id) ? 'currentColor' : 'none'} />{prefs.liked.includes(c.id) ? 'Liked' : 'Like'}
                </button>
                <button onClick={() => setPrefs({ saved: toggleIn(prefs.saved, c.id) })} aria-pressed={prefs.saved.includes(c.id)} title="Save to Kol SCA, under My Classes">
                  <ISave size={28} fill={prefs.saved.includes(c.id) ? 'currentColor' : 'none'} />{prefs.saved.includes(c.id) ? 'Saved' : 'Save'}
                </button>
                <button onClick={() => setAbout(c.id)} aria-label="About this class"><IInfo size={28} />About</button>
                <button title="Share class" onClick={() => openShare(c)}>
                  <IShare size={28} />Share
                </button>
              </div>
            </section>
          );
        })}
          </div>
        ))}
        {/* Empty only once everything has loaded: while the older classes are on their way, say so instead. */}
        {cards.length === 0 && (data.older && topic !== 'my:following' ? (
          <div className="feed-empty" role="status">
            <span className="spin" aria-hidden="true" />
            <h2>Looking…</h2>
            <p>Going through the older classes for {labelOf(topic)}.</p>
          </div>
        ) : (
          <div className="feed-empty">
            <h2>{topic.startsWith('q:') ? 'No classes found' : 'Nothing here yet'}</h2>
            <p>{topic === 'my:following' ? 'You are not following anyone now.' : topic.startsWith('q:') ? `Nothing matches ${labelOf(topic)}. Check the spelling or try fewer words.` : `No classes for ${labelOf(topic)} right now. New ones appear as soon as a teacher posts.`}</p>
            {data.olderFailed && <Trouble text="The older classes did not load." onRetry={retryOlder} />}
            {topic.startsWith('q:') && <a className="btn" href="#/explore">Change search</a>}
            <button className={'btn' + (topic.startsWith('q:') ? ' ghost' : '')} onClick={() => setTopic('For You')}>Back to For You</button>
          </div>
        ))}
      </div>

      <header className="feed-top">
        <h1 className="sr-only">Kol SCA: Torah classes from the Sephardic Community Alliance</h1>
        <div className="feed-brand">
          <span className="mark sca"><img src="./brand/sca-icon-white.png" alt="Sephardic Community Alliance" /></span>
          <span><strong>Kol SCA</strong><small>Sephardic Community Alliance</small></span>
          <span className="grow" />
          {erubUp.length > 0 && <a className="erub-pill" href="#/week"><span className="dot good" />ERUB {erubUp.length === data.erub.length ? 'UP' : erubUp[0].short.toUpperCase() + ' UP'}</a>}
          <ViewToggle />
        </div>
        <div className="chips scroll">
          {/* One tap each, for the car: only classes that simply play, and straight back into the last one. */}
          {/* Audio only is chosen under Filters (Explore, or Home's list). When it is on, it shows here so it is never working unseen, with one tap to turn it off. */}
          {audioOnly && <button className="chip on" aria-pressed="true" onClick={() => setFilters({ format: 'all' })} aria-label="Audio only is on. Tap to turn it off."><IWave size={16} />Audio only ×</button>}
          {others > 0 && <button className="chip on" onClick={() => setFilters(audioOnly ? { ...NONE, format: 'audio' } : NONE)} aria-label={`${others} more ${others === 1 ? 'filter is' : 'filters are'} on. Remove.`}>{others} {others === 1 ? 'filter' : 'filters'}<IX size={14} /></button>}
          {topics.flatMap((t) => [
            <button key={t} className={'chip' + (t === topic ? ' on' : '')} aria-pressed={t === topic} onClick={() => setTopic(t)}>{labelOf(t).replace(/^Today’s daf: /, 'Daf: ')}</button>,
            // While looking at only the teachers you follow, the way to change who that is sits right beside it.
            ...(t === 'my:following' && topic === t ? [<a key="edit" className="chip outline" href="#/saved">Edit teachers</a>] : []),
          ])}
        </div>
      </header>
      {columns.length > 1 && <div className="feed-dots" aria-hidden="true">{columns.slice(0, 12).map((col, i) => <span key={col.teacherId} className={i === activeCol ? 'on' : ''} />)}</div>}
      {current && <div className="feed-progress" style={{ width: `${(current.duration ? current.time / current.duration : 0) * 100}%` }} />}
      {toast && <div className="toast" role="status">{toast}</div>}
      {(insta || warmSp) && (() => {
        // Instagram videos play in Instagram's own player, opened over the feed. A Spotify class's player is got ready,
        // out of sight, while its card is on screen, so that the tap on "Listen here" can start it.
        const c = data.classes.find((x) => x.id === (insta || warmSp));
        if (!c || !embedSrc(c)) return null;
        const shut = () => { if (c.spotify) pauseSpotify(c.id); setInsta(''); };
        return (
          <div key={c.id} className={'sheet-back' + (insta ? '' : ' warm')} aria-hidden={!insta} onClick={shut}>
            <div className={'sheet insta-sheet' + (c.spotify ? ' spot' : '')} role="dialog" aria-label={c.title} onClick={(e) => e.stopPropagation()}>
              <div className="spread">{c.spotify ? <span /> : <b className="insta-title">{c.title}</b>}<button className="btn small ghost" onClick={shut}>Close</button></div>
              {c.spotify ? <SpotifyPlayer c={c} t={teacher(c.teacherId)} /> : <Embed c={c} t={teacher(c.teacherId)} tall />}
              <div className="label kol-label">IN KOL SCA</div>
              <KolActs c={c} t={teacher(c.teacherId)} />
            </div>
          </div>
        );
      })()}
      {speed && (() => {
        const video = speed === 'video';
        const now = video ? vRate : p.rate;
        const step = video ? 0.25 : 0.1;
        const set = (n: number) => (video ? vSetRate(n) : p.setSpeed(n));
        const show = (n: number) => String(Math.round(n * 100) / 100);
        return (
          <div className="sheet-back" onClick={() => setSpeedOpen('')}>
            <div className="sheet speed" role="dialog" aria-label="Playback speed" onClick={(e) => e.stopPropagation()}>
              <h2>Speed</h2>
              <div className="speed-row">
                <button className="round line" onClick={() => set(now - step)} disabled={now <= 0.5} aria-label="Slower">−</button>
                <b className="speed-now" aria-live="polite">{show(now)}×</b>
                <button className="round line" onClick={() => set(now + step)} disabled={now >= (video ? 2 : 3)} aria-label="Faster">+</button>
              </div>
              <div className="chips wrap center speed-chips">{[0.75, 1, 1.25, 1.5, 1.75, 2].map((n) => <button key={n} className={'chip' + (Math.abs(now - n) < 0.01 ? ' on' : '')} aria-pressed={Math.abs(now - n) < 0.01} onClick={() => set(n)}>{show(n)}×</button>)}</div>
              {video && <p className="muted small center">YouTube videos change speed in steps of 0.25.</p>}
              <button className="btn wide ghost" onClick={() => setSpeedOpen('')}>Done</button>
            </div>
          </div>
        );
      })()}
      {about && (() => {
        const c = data.classes.find((x) => x.id === about);
        if (!c) return null;
        const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
        return (
          <div className="sheet-back" onClick={() => setAbout('')}>
            <div className="sheet about" role="dialog" aria-label="About this class" onClick={(e) => e.stopPropagation()}>
              <h2>{c.title}</h2>
              <p className="muted flush">{[teacher(c.teacherId)?.name, c.show && c.show !== c.teacherId ? 'From ' + teacher(c.show)?.name : '', undated(c.date) ? '' : 'Uploaded ' + new Date(c.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }), minutes(c.durationSec), c.film ? 'Sound only' : c.kind === 'video' ? 'Video' : ''].filter(Boolean).join(' · ')}</p>
              {c.summary && <p className="answer-sum flush"><span className="ai-tag">AI summary</span> {c.summary}</p>}
              {c.kind === 'audio' && (c.chapters || []).length > 0 && <>
                <div className="label">JUMP TO A PART</div>
                <div className="parts">{c.chapters!.map(([at, title]) => <button key={at} className="part" onClick={() => { p.play(c, at); setAbout(''); }}><IPlay size={12} /><b>{clock(at)}</b><span>{title}</span></button>)}</div>
              </>}
              {(c.youtubeId || c.instagram || c.spotify) && <a className="btn wide ghost" href={c.youtubeId ? tubeLink(c.youtubeId) : c.link} target="_blank" rel="noreferrer">Open in {c.spotify ? 'Spotify' : c.instagram ? 'Instagram' : 'YouTube'}</a>}
              {prefs.heard?.[c.id]
                ? <button className="btn wide ghost" onClick={() => markHeard(c.id, false)}>✓ {c.kind === 'video' ? 'Watched' : 'Heard'} · tap to clear</button>
                : <button className="btn wide ghost" onClick={() => markHeard(c.id)}>Mark as {c.kind === 'video' ? 'watched' : 'heard'}</button>}
              <button className="btn wide ghost" onClick={() => setAbout('')}>Close</button>
            </div>
          </div>
        );
      })()}
      {hideAsk && (
        <div className="sheet-back" onClick={() => setHideAsk('')}>
          <div className="sheet" role="dialog" aria-label="Hide teacher" onClick={(e) => e.stopPropagation()}>
            <h2>Hide {teacher(hideAsk)?.name} from your feed?</h2>
            <p className="muted">You won’t see their classes while swiping. You can still find them in Explore, and bring them back from their page.</p>
            <button className="btn wide" onClick={() => hide(hideAsk)}>Hide from my feed</button>
            <button className="btn wide ghost" onClick={() => setHideAsk('')}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Parasha, then the daf, then a coming holiday.
const WEEK_ORDER = ['wk:perasha', 'wk:daf', 'wk:holiday'];

// The first time the feed is seen: how it moves, in one picture, over the first card. One tap (or the button) and it
// is gone for good. A feed that goes two ways is the one thing here people cannot guess.
function Coach({ onDone }: { onDone: () => void }) {
  return (
    <div className="coach" role="dialog" aria-label="How the feed works" onClick={onDone}>
      <div className="coach-box" onClick={(e) => e.stopPropagation()}>
        <h2>How the feed works</h2>
        <div className="coach-row">
          <span className="coach-pic up" aria-hidden="true"><i>↑</i><i>↓</i></span>
          <p><b>Swipe up or down</b><span>More classes from the same teacher</span></p>
        </div>
        <div className="coach-row">
          <span className="coach-pic side" aria-hidden="true"><i>←</i><i>→</i></span>
          <p><b>Swipe left or right</b><span>Move to another teacher</span></p>
        </div>
        <div className="coach-row">
          <span className="coach-pic tap" aria-hidden="true"><i>▶</i></span>
          <p><b>Tap the picture</b><span>Play or pause the class</span></p>
        </div>
        <button className="btn wide" onClick={onDone} autoFocus>Got it</button>
      </div>
    </div>
  );
}
