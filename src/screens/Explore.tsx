import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, ClassItem, SearchEntry, Teacher } from '../types';
import { Avatar, ClassRow, DocRow } from '../ui';
import { ISearch } from '../icons';
import { fold, matches, parashaQuery, titleNamesParasha } from '../search';
import { findClasses, perashaNow, resourceLine } from '../util';
import { ask, prepare, type Answer } from '../ask';
import { usePlayer } from '../player';
import { IPlay } from '../icons';
import { kept, keep, useKeptScroll } from '../keep';
import { NONE, activeCount, applyFilters, filterDocs, setFilters, showsReading, useFilters } from '../filters';
import { FilterBar } from './Home';
import { usePrefs } from '../store';
import { NoneFound, SkeletonRows, Trouble, retryOlder } from '../states';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// A class found by what was said in it: the AI summary, and the parts of the class to jump to.
function AnswerCard({ c, teacher, a }: { c: ClassItem; teacher?: Teacher; a: Answer }) {
  const p = usePlayer();
  const [all, setAll] = useState(false);
  const [wide, setWide] = useState(false);
  const parts = c.chapters || [];
  const shown = all ? parts.map((_, n) => n) : a.part >= 0 && parts[a.part] ? [a.part] : [];
  return (
    <div className="answer">
      <ClassRow c={c} teacher={teacher} brief={false} />
      {/* Two lines, opening to the whole summary when pressed. */}
      <button className={'answer-sum clamp' + (wide ? ' open' : '')} aria-expanded={wide} onClick={() => setWide(!wide)}><span><span className="ai-tag">AI summary</span> {a.summary}</span><b>{wide ? 'Show less' : 'Read more'}</b></button>
      {shown.map((n) => <button key={n} className="part" onClick={() => p.play(c, parts[n][0])}><IPlay size={12} /><b>{clock(parts[n][0])}</b><span>{parts[n][1]}</span></button>)}
      {parts.length > 1 && !all && <button className="part more" onClick={() => setAll(true)}>All {parts.length} parts of this class</button>}
    </div>
  );
}

type Ready = ReturnType<typeof prepare>;
// Background work waits for the phone to be idle where the browser can say so, and otherwise leaves gaps, so a tap or a
// page being drawn always goes first.
const later = (f: () => void) => { const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => void }).requestIdleCallback; if (ric) ric(f, { timeout: 400 }); else setTimeout(f, 24); };
const NOT_READY: Ready = [];
// Someone is waiting on a search: the preparing goes at full pace (still in slivers, so typing stays smooth).
let hurry = false;
type Prep = { index: unknown; classes: unknown; ready: Ready; done: boolean; subs: Set<() => void> };
let prepNow: Prep | null = null;
function prepareSlowly(index: SearchEntry[], classes: ClassItem[], bySid: Map<string | undefined, ClassItem>): Prep {
  if (prepNow && prepNow.index === index && prepNow.classes === classes) return prepNow;
  const mine: Prep = (prepNow = { index, classes, ready: [], done: false, subs: new Set() });
  const todo = index.filter((e) => bySid.has(e.i));
  let i = 0;
  const step = () => {
    if (prepNow !== mine) return; // a newer list of classes has arrived; that one is being prepared now
    const began = performance.now();
    while (i < todo.length && performance.now() - began < (hurry ? 14 : 8)) { mine.ready.push(...prepare(todo.slice(i, i + 8), (sid) => bySid.get(sid)?.title || '')); i += 8; }
    if (i < todo.length) (hurry ? setTimeout(step, 0) : later(step)); else { mine.done = true; mine.subs.forEach((f) => f()); }
  };
  later(step);
  return mine;
}

let words: Promise<unknown[]> | null = null;
const searchWords = () => words || (words = fetch('./data/search.json').then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((j) => (Array.isArray(j) ? j : [])).catch((e) => { words = null; throw e; }));

export function Explore({ data, place: startPlace, pickTopic }: { data: AppData; place?: string; pickTopic: (t: string) => void }) {
  // The search and the school or shul chosen are remembered, so Back from a teacher or a class returns to them.
  const [q, setQ] = useState(() => kept('explore:q', ''));
  const [place, setPlace] = useState(() => startPlace || kept('explore:place', 'All'));
  useEffect(() => { keep('explore:q', q); keep('explore:place', place); }, [q, place]);
  const places = useMemo(() => ['All', ...[...new Set(data.teachers.flatMap((t) => t.affiliations))].sort()], [data]);
  const teachers = data.teachers.filter((t) => place === 'All' || t.affiliations.includes(place));
  const teacher = (id: string) => data.teachers.find((t) => t.id === id);
  const needle = q.trim();
  const slow = useDeferredValue(needle);
  // The AI search index is only fetched once someone starts typing.
  // Once fetched it is kept for the visit, so coming back to a search shows its results at once, not a loading state.
  const [index, setIndexNow] = useState<SearchEntry[] | null>(() => kept<SearchEntry[] | null>('explore:index', null));
  const setIndex = (v: SearchEntry[] | null) => { keep('explore:index', v); setIndexNow(v); };
  const [indexFailed, setIndexFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const typing = !!needle;
  // The words to search (every summary and topic) are a separate file. It is fetched as soon as this screen opens, not
  // at the first letter typed, and kept for the rest of the visit: the first search used to wait seconds for it.
  // It is a large file, so it is not fetched just for opening this screen: it is fetched when the search box is tapped
  // (a moment before the first letter), or straight away if a search is already typed.
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (index || indexFailed || !(typing || wanted)) return;
    let live = true;
    searchWords().then((j) => live && setIndex(j)).catch(() => live && setIndexFailed(true));
    return () => { live = false; };
  }, [typing, wanted, index, indexFailed, tries]);
  const [allPlaces, setAllPlaces] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useKeptScroll('explore', index ? 1 : 0);
  const bySid = useMemo(() => new Map(data.classes.map((c) => [c.sid, c])), [data]);
  // Getting the words of every class ready to search is seconds of work on a phone. It used to be done in one go each
  // time this screen opened, which froze the whole app for those seconds (a tap on Explore changed the address and then
  // nothing moved). Now it is done once per visit to the site, in the background, a sliver at a time.
  const prep = useMemo(() => (index ? prepareSlowly(index, data.classes, bySid) : null), [index, data.classes, bySid]);
  hurry = typing;
  const [, prepared] = useState(0);
  useEffect(() => {
    if (!prep || prep.done) return;
    const f = () => prepared((x) => x + 1);
    prep.subs.add(f);
    return () => { prep.subs.delete(f); };
  }, [prep]);
  const ready = prep?.done ? prep.ready : NOT_READY;
  const answersAll = useMemo(() => (slow.length >= 3 ? ask(slow, ready) : []), [slow, ready]);
  const answered = new Set(answersAll.map((a) => a.sid));
  // Results follow the typing a beat behind, so the keyboard never waits on the search.
  const filters = useFilters();
  const prefs = usePrefs();
  const everyFound = useMemo(() => (slow ? findClasses(data, slow) : []), [data, slow]);
  const allFound = useMemo(() => applyFilters(everyFound, filters, prefs), [everyFound, filters, prefs]);
  const pass = useMemo(() => new Set(applyFilters(data.classes, filters, prefs).map((c) => c.sid)), [data.classes, filters, prefs]);
  // A search that is a parasha's name shows only that parasha's classes, here too: the search of what was said in each
  // class is looser, and would bring back the look-alike names.
  const named = useMemo(() => (parashaQuery(slow) ? new Set(everyFound.map((c) => c.sid)) : null), [slow, everyFound]);
  const answers = answersAll.filter((a) => pass.has(a.sid) && (!named || named.has(a.sid)));
  const found = allFound.filter((c) => !answered.has(c.sid || '')).slice(0, 60);
  const everyDoc = useMemo(() => (slow ? (data.docs || []).filter((d) => { const pq = parashaQuery(slow); return pq ? titleNamesParasha(fold(d.title).split(' '), pq) : matches(slow, d.title + ' ' + (teacher(d.teacherId)?.name || '')); }).slice(0, 12) : []), [data, slow]);
  // Written pieces are left out once a filter about classes is on, and are all that shows under Reading.
  const foundDocs = showsReading(filters) ? filterDocs(everyDoc, filters, prefs) : [];
  const allDocs = useMemo(() => filterDocs(data.docs || [], filters, prefs), [data.docs, filters, prefs]);
  const browse = useMemo(() => (needle ? [] : applyFilters(data.classes, filters, prefs)), [needle, data.classes, filters, prefs]);
  const foundTeachers = useMemo(() => (slow ? data.teachers.filter((t) => matches(slow, t.name)) : []), [data, slow]);
  // Three states, never two at once. Still looking: the results are a beat behind the typing, the index of what was
  // said in each class is on its way, or the older classes are. Nothing found: only once all of that has finished.
  const total = found.length + foundTeachers.length + answers.length + foundDocs.length;
  // While the results are still catching up with what was typed, the old ones are taken away, not left on show.
  // …and held back until the index of what was said in each class has arrived, so the list is drawn once, in its final
  // order, and never shifts under someone who has started reading it.
  // Matches by title and teacher are shown at once. Matches from what was said inside the classes join them when that
  // (large) list is ready, under a line saying it is still looking. Holding everything back for it meant seconds of blank.
  const behind = slow !== needle;
  const looking = behind || (typing && !index && !indexFailed) || (typing && !!index && !prep?.done) || !!data.older;
  // This week's shortcuts
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const sc = data.shortcuts;
  const daf = sc?.daf[todayKey];
  const week = perashaNow(data, now);
  const holidayIn = sc?.holiday ? Math.round((new Date(sc.holiday.date + 'T12:00:00').getTime() - now.getTime()) / 86400000) : 0;
  const shortcuts = [
    daf && { label: 'Today’s daf', value: `${daf.tractate} ${daf.page}`, go: () => setQ(`${daf.tractate} ${daf.page}`) },
    week && { label: 'This week’s parasha', value: week.name, go: () => setQ(week.search[0]) },
    sc?.holiday && { label: holidayIn <= 0 ? 'Holiday now' : `Holiday in ${holidayIn} day${holidayIn === 1 ? '' : 's'}`, value: sc.holiday.name, go: () => setQ(sc.holiday!.name) },
  ].filter(Boolean) as { label: string; value: string; go: () => void }[];
  const filtering = activeCount(filters) > 0;
  const reads = filters.format === 'reading';
  const newest = <>
    <div className="label">{reads ? (filtering && filters.show.length ? 'TO READ · ' + allDocs.length : 'NEWEST TO READ') : filtering ? `${browse.length.toLocaleString()} ${browse.length === 1 ? 'CLASS MATCHES' : 'CLASSES MATCH'}` : 'NEWEST CLASSES'}</div>
    {!reads && filtering && browse.length > 1 && <button className="btn wide" onClick={() => pickTopic('For You')}>Swipe through all {browse.length.toLocaleString()} in the feed</button>}
    {reads
      ? <div className="rows">{allDocs.slice(0, 12).map((d) => <DocRow key={d.id} d={d} teacher={teacher(d.teacherId)} />)}</div>
      : <div className="rows">{browse.slice(0, filtering ? 12 : 8).map((c) => <ClassRow key={c.id} c={c} teacher={teacher(c.teacherId)} />)}</div>}
    {reads && allDocs.length === 0 && <div className="none-found" role="status"><h2>Nothing to read from the teachers you follow.</h2><button className="btn small" onClick={() => setFilters({ show: [] })}>Show all written pieces</button></div>}
    {!reads && filtering && browse.length === 0 && <div className="none-found" role="status"><h2>No classes match your current filters.</h2><button className="btn small" onClick={() => setFilters(NONE)}>Clear filters</button></div>}
  </>;
  return (
    <div className="page">
      <div className="head"><h1>Explore</h1><span className="grow" /><a className="chip outline" href="#/saved">My Classes</a><img className="sca" src="./brand/sca-icon-white.png" alt="Sephardic Community Alliance" /></div>
      <label className="search"><ISearch size={20} /><span className="sr">Search</span>
        <input ref={box} type="search" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setWanted(true)} placeholder="Search or ask a question" />
        {q && <button type="button" className="search-x" onClick={() => { setQ(''); box.current?.focus(); }} aria-label="Clear search">×</button>}
      </label>
      <FilterBar data={data} base={needle ? everyFound : data.classes} reading={needle ? filterDocs(everyDoc, filters, prefs).length : allDocs.length} />
      {needle ? (
        <>
          {!behind && <>
          {allFound.length > 1 && <button className="btn wide" onClick={() => pickTopic('q:' + needle)}>Swipe through all {allFound.length} in the feed</button>}
          {foundTeachers.length > 0 && <div className="people one">{foundTeachers.map((t) => <a key={t.id} className="person" href={'#/teacher/' + t.id}><Avatar t={t} /><span>{t.name}</span></a>)}</div>}
          {answers.length > 0 && <>
            <div className="label">CLASSES THAT DEAL WITH THIS</div>
            <div className="rows">{answers.map((a) => { const c = bySid.get(a.sid)!; return <AnswerCard key={a.sid} c={c} teacher={teacher(c.teacherId)} a={a} />; })}</div>
            {found.length > 0 && <div className="label">ALSO BY TITLE</div>}
          </>}
          <div className="rows">{found.map((c) => <ClassRow key={c.id} c={c} teacher={teacher(c.teacherId)} />)}</div>
          {foundDocs.length > 0 && <><div className="label">TO READ</div><div className="rows">{foundDocs.map((d) => <DocRow key={d.id} d={d} teacher={teacher(d.teacherId)} />)}</div></>}
          </>}
          {looking && <>
            {total > 0 && !behind && <p className="muted small">Still looking through {data.older ? 'older classes' : 'what was said in each class'}…</p>}
            <SkeletonRows n={total > 0 && !behind ? 2 : 5} label={`Searching for ${needle}`} />
          </>}
          {indexFailed && <Trouble text={total > 0 ? 'Could not search inside the classes, so these are matches by title only.' : 'Could not search inside the classes just now.'} onRetry={() => { setIndexFailed(false); setTries(tries + 1); }} />}
          {data.olderFailed && <Trouble text={total > 0 ? 'The older classes did not load, so some results may be missing.' : 'The older classes did not load, so this search could not finish.'} onRetry={retryOlder} />}
          {!looking && total === 0 && !data.olderFailed && activeCount(filters) > 0 && everyFound.length + everyDoc.length > 0 && (
            <div className="none-found" role="status"><h2>No classes match your current filters.</h2><p className="muted">“{needle}” has {everyFound.length} {everyFound.length === 1 ? 'class' : 'classes'} without them.</p><button className="btn small" onClick={() => setFilters(NONE)}>Clear filters</button></div>
          )}
          {!looking && total === 0 && !data.olderFailed && !(activeCount(filters) > 0 && everyFound.length + everyDoc.length > 0) && (
            <NoneFound query={needle} onClear={() => { setQ(''); box.current?.focus(); }} onEdit={() => { box.current?.focus(); box.current?.select(); }}>
              {shortcuts.length > 0 && <div className="chips wrap center">{shortcuts.map((s) => <button key={s.label} className="chip outline" onClick={s.go}>{s.value}</button>)}</div>}
            </NoneFound>
          )}
        </>
      ) : (
        <>
          {/* With a filter on, what it matches comes first, straight under the chips, with the way into the feed. */}
          {filtering && newest}
          {shortcuts.length > 0 && <>
            <div className="label">THIS WEEK</div>
            <div className="shortcuts">{shortcuts.map((s) => <button key={s.label} onClick={s.go}><span>{s.label}</span><b>{s.value}</b></button>)}</div>
          </>}
          <div className="label">TOPICS</div>
          <div className="chips wrap">{data.topics.map((t) => <button key={t} className="chip" onClick={() => pickTopic(t)}>{t === 'Daf Yomi' ? 'Gemara › Daf Yomi' : t}</button>)}</div>

          <div className="label">RABBIS &amp; TEACHERS · BY SCHOOL OR SHUL</div>
          {/* On a phone this row scrolls sideways. On a computer it wrapped into seven rows and pushed the teachers off
              the screen, so there it is one row with a way to open the rest; the chosen one is always in view. */}
          <div className={'places' + (allPlaces ? ' all' : '')}>
            <div className="chips scroll bleed">{(allPlaces ? places : [...places].sort((a, b) => Number(b === place) - Number(a === place))).map((pl) => <button key={pl} className={'chip' + (pl === place ? ' on' : '')} aria-pressed={pl === place} onClick={() => setPlace(pl)}>{pl}</button>)}</div>
            <button className="chip outline places-all" aria-expanded={allPlaces} onClick={() => setAllPlaces(!allPlaces)}>{allPlaces ? 'Show fewer' : `Show all ${places.length}`}</button>
          </div>
          <div className={'people' + (teachers.length <= 4 ? ' one' : '')}>{teachers.map((t) => <a key={t.id} className="person" href={'#/teacher/' + t.id}><Avatar t={t} /><span>{t.name}</span></a>)}</div>

          <a className="panel live" href="#/resources"><span><strong>Community Resources</strong><span className="muted small">{resourceLine(data)}</span></span><span aria-hidden="true">›</span></a>

          {!filtering && newest}
        </>
      )}
    </div>
  );
}
