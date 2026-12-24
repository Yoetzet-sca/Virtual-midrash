import { Component, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useGone } from './gone';
import type { ReactNode } from 'react';
import type { AppData, ClassItem } from './types';
import { usePrefs, setPrefs, getPrefs } from './store';
import { PlayerProvider, usePlayer } from './player';
import { Feed } from './screens/Feed';
import { TeacherPage } from './screens/Teacher';
import { Explore } from './screens/Explore';
import { Week } from './screens/Week';
import { Resources } from './screens/Resources';
import { Give } from './screens/Give';
import { Library } from './screens/Library';
import { Welcome } from './screens/Welcome';
import { Privacy } from './screens/Privacy';
import { ICal, IHeart, IHome, ISaved, ISearch } from './icons';
import { MiniPlayer, FullPlayer } from './playerui';
import { ShareSheet } from './share';
import { DocReader } from './reader';
import { setBusy, startUpdates } from './update';
import { setShared } from './store';
import { NONE, TODAY, setFilters } from './filters';

// Someone who arrives on a link to one class (from WhatsApp, say) goes straight to that class. The welcome, with its
// topics and teachers to pick, waits for the next time they open the app.
const cameForAClass = /^#\/class\//.test(location.hash);
// A link can ask for a class to start part-way in ("…?t=760"): pressing play on that class starts there.
const linked = /^#\/class\/([^?]+)\?t=(\d+)/.exec(location.hash);
if (linked) { try { setShared(decodeURIComponent(linked[1]), Number(linked[2])); } catch { /* a bad link: open the class from the start */ } history.replaceState(null, '', location.pathname + location.search + '#/class/' + linked[1]); }
startUpdates();
import { HomeList } from './screens/Home';
import { newFromFollowed } from './util';
import { go } from './ui';
import { startAnalytics } from './analytics';
import { InstallPrompt } from './install';
import { Reader } from './screens/Reader';
import { useWide, Sidebar, DesktopHome, ClassPanel, PlayerBar } from './screens/Desktop';

const useHash = () => {
  const [h, setH] = useState(location.hash.replace(/^#\/?/, ''));
  useEffect(() => { const f = () => setH(location.hash.replace(/^#\/?/, '')); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h;
};

const TABS = [
  { id: '', label: 'Home', icon: IHome },
  { id: 'explore', label: 'Explore', icon: ISearch },
  { id: 'week', label: 'This Week', icon: ICal },
  { id: 'saved', label: 'My Classes', icon: ISaved },
  { id: 'give', label: 'Give', icon: IHeart },
];

function Shell({ data }: { data: AppData }) {
  const prefs = usePrefs();
  // The address changes the moment a tab is tapped. The bottom bar follows that at once; the page itself follows a
  // beat later if the phone is busy drawing it. Before, the bar and the page changed together, so on a busy phone a tap
  // seemed to do nothing for a few seconds (the address had changed, the screen had not). Drawing the page this way can
  // also be interrupted, so a second tap is not stuck behind the first.
  const hashNow = useHash();
  const hash = useDeferredValue(hashNow);
  const [topic, setTopic] = useState('For You');
  const [route, ...rest] = hash.split('/');
  const arg = rest.length ? decodeURIComponent(rest.join('/')) : undefined;

  // Every hook is called before the welcome screen's early return: React needs the same hooks on every render, and
  // calling these two only after onboarding left a blank screen the moment someone finished or skipped the welcome.
  const wide = useWide();
  // "Today's new recordings" (from This Week): a clean start — no filter or chip left over from earlier — on the newest.
  useEffect(() => { if (route === 'new') { setFilters(NONE); setTopic(TODAY); location.replace(location.pathname + location.search + '#/'); } }, [route]); // eslint-disable-line react-hooks/exhaustive-deps
  // On a computer a class opens over the page you were on, so that page is remembered underneath it.
  const under = useRef<{ route: string; arg?: string } | null>(null);
  const p = usePlayer();
  useEffect(() => { setBusy(() => p.playing); }, [p.playing]);
  // The browser tab (and a bookmark, and the history list) names the class or teacher being looked at.
  useEffect(() => {
    const c = route === 'class' ? data.classes.find((x) => x.id === arg) : undefined;
    const t = route === 'teacher' ? data.teachers.find((x) => x.id === arg) : c ? data.teachers.find((x) => x.id === c.teacherId) : undefined;
    document.title = c ? `${c.title} · ${t?.name || 'Kol SCA'} · Kol SCA` : t ? `${t.name} · Kol SCA` : 'Kol SCA · Sephardic Community Alliance';
  }, [route, arg, data]);
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => { const f = () => setOffline(!navigator.onLine); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f); }; }, []);
  if (!prefs.onboarded && !cameForAClass) {
    return <Welcome data={data} onDone={() => { setPrefs({ onboarded: true }); location.hash = '/'; }} />;
  }
  if (route !== 'class') under.current = { route, arg };
  const page = (r: string, a?: string) => <>
    {r === 'teacher' && <TeacherPage data={data} id={a || ''} />}
    {r === 'explore' && <Explore data={data} place={a} pickTopic={(t) => { setTopic(t); go('/'); }} />}
    {r === 'week' && <Week data={data} place={a} pickTopic={(t) => { setTopic(t); go('/'); }} />}
    {r === 'resources' && <Resources data={data} />}
    {r === 'give' && <Give data={data} place={a} />}
    {r === 'saved' && <Library data={data} />}
    {r === 'privacy' && <Privacy data={data} />}
    {r === 'reader' && <Reader data={data} />}
  </>;
  if (wide) {
    const at = route === 'class' ? under.current || { route: '', arg: undefined } : { route, arg };
    const menu = at.route === 'teacher' ? 'explore' : at.route === 'reader' ? 'week' : at.route; // Privacy lights up nothing
    return (
      <div className="desk">
        <Sidebar data={data} tab={menu} />
        <main className="d-main" key={at.route + '/' + (at.arg || '')}>
          {at.route === '' ? <DesktopHome data={data} topic={topic} setTopic={setTopic} openClass={route === 'class' ? arg : ''} /> : <div className="d-page">{page(at.route, at.arg)}</div>}
        </main>
        <PlayerBar data={data} />
        {route === 'class' && <ClassPanel data={data} id={arg || ''} onClose={() => (under.current ? history.back() : go('/'))} />}
        <ShareSheet data={data} />
      <DocReader />
        {offline && <div className="offline" role="status">You’re offline. Classes will play again when you’re back online.</div>}
      </div>
    );
  }
  // Home is the swiping feed unless this person switched it to the list. A class opened by link always opens in the feed.
  const asList = route === '' && prefs.homeView === 'list';
  const isFeed = (route === '' && !asList) || route === 'class';
  const tab = isFeed || asList || route === 'privacy' ? '' : route === 'teacher' ? 'explore' : route === 'reader' || route === 'resources' ? 'week' : route;
  const fresh = newFromFollowed(data, prefs).length;
  const routeNow = hashNow.split('/')[0];
  const tabNow = routeNow === '' || routeNow === 'class' || routeNow === 'privacy' ? '' : routeNow === 'teacher' ? 'explore' : routeNow === 'reader' || routeNow === 'resources' ? 'week' : routeNow;
  return (
    <div className={'shell' + (hashNow !== hash ? ' turning' : '')}>
      {/* A new page gets a fresh scrolling area, so it opens at its top and never at wherever the last page was left. */}
      <main key={isFeed ? 'feed' : asList ? 'list' : route + '/' + (arg || '')} className={isFeed ? 'main feed-main' : 'main'}>
        {isFeed && <Feed data={data} startId={route === 'class' ? arg : undefined} topic={topic} setTopic={setTopic} />}
        {asList && <HomeList data={data} />}
        {page(route, arg)}
      </main>
      {!isFeed && <MiniPlayer data={data} />}
      {!isFeed && <InstallPrompt />}
      <nav className="nav">
        {TABS.map((t) => <a key={t.id} href={'#/' + t.id} className={t.id === tabNow ? 'on' : ''} aria-current={t.id === tabNow ? 'page' : undefined}>{<t.icon />}{t.label}{t.id === 'saved' && fresh > 0 && <span className="nav-dot" aria-label={`${fresh} new from teachers you follow`}>{fresh > 9 ? '9+' : fresh}</span>}</a>)}
      </nav>
      {!isFeed && <FullPlayer data={data} />}
      <ShareSheet data={data} />
      <DocReader />
      {offline && <div className="offline" role="status">You’re offline. Classes will play again when you’re back online.</div>}
    </div>
  );
}

// If any screen fails, say so and offer a way back, rather than leaving an empty page.
class Safe extends Component<{ children: ReactNode }, { broke: boolean }> {
  state = { broke: false };
  static getDerivedStateFromError() { return { broke: true }; }
  render() {
    if (!this.state.broke) return this.props.children;
    return (
      <div className="state">
        <h1>Something went wrong</h1>
        <p>Sorry about that. Reloading usually fixes it.</p>
        <button className="btn" onClick={() => { location.hash = '/'; location.reload(); }}>Reload Kol SCA</button>
      </div>
    );
  }
}

export function App() {
  const [data, setData] = useState<AppData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let first: AppData | null = null;
    // The newest classes are on screen; the rest of the archive follows. Three tries, then carry on with what there is,
    // and say so wherever someone is searching, with a way to try again.
    const rest = (d: AppData, tries: number): Promise<void> => fetch('./data/older.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((o: { classes: ClassItem[]; docs: AppData['docs'] }) => setData({ ...d, classes: [...d.classes, ...o.classes].sort((a, b) => b.date.localeCompare(a.date)), docs: o.docs, older: 0 }))
      .catch(() => (tries > 1 ? new Promise<void>((ok) => setTimeout(ok, 4000)).then(() => rest(d, tries - 1)) : setData({ ...d, older: 0, olderFailed: true })));
    fetch('./data/app.json', { cache: 'no-cache' }).then((r) => r.json()).then((d: AppData) => {
      startAnalytics(d.analytics?.goatcounter);
      first = d;
      setData(d);
      if (d.older) rest(d, 3);
    }).catch(() => setFailed(true));
    const again = () => { if (first?.older) { setData(first); rest(first, 2); } };
    addEventListener('kol:older', again);
    return () => removeEventListener('kol:older', again);
  }, []);
  if (failed) return <div className="state"><h1>{navigator.onLine ? 'Can’t load classes right now' : 'You’re offline'}</h1><p>{navigator.onLine ? 'Check your connection and try again.' : 'Kol SCA needs a connection to load and play classes. Reconnect and try again.'}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>;
  // Someone arriving at one particular class (a shared link, or the class they were in the middle of) waits the extra
  // moment for the archive when that class is in it, so the feed opens on the right card.
  const wanted = data?.older ? [(location.hash.match(/^#\/class\/(.+)/) || [])[1], Object.entries(getPrefs().positions).sort((a, b) => b[1][1] - a[1][1])[0]?.[0]].filter(Boolean).map((x) => { try { return decodeURIComponent(x as string); } catch { return x; } }) : [];
  const waiting = wanted.some((id) => !data!.classes.some((c) => c.id === id));
  if (!data || waiting) return <div className="state"><img src="./brand/sca-icon-white.png" alt="" width={96} /></div>;
  return <Ready data={data} />;
}

// Classes found to be taken down are left out everywhere.
function Ready({ data }: { data: AppData }) {
  const gone = useGone();
  const shown = useMemo(() => (Object.keys(gone).length ? { ...data, classes: data.classes.filter((c) => !gone[c.id]) } : data), [data, gone]);
  return <Safe><PlayerProvider teachers={shown.teachers} classes={shown.classes}><Shell data={shown} /><GoneNote /></PlayerProvider></Safe>;
}

function GoneNote() {
  const [note, setNote] = useState('');
  useEffect(() => {
    let t = 0;
    const on = () => { setNote('That class is no longer available, so it has been removed from your list.'); clearTimeout(t); t = window.setTimeout(() => setNote(''), 4000); };
    window.addEventListener('kol:gone', on);
    return () => { window.removeEventListener('kol:gone', on); clearTimeout(t); };
  }, []);
  return note ? <div className="gone-note" role="status">{note}</div> : null;
}
