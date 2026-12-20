import { Component, useEffect, useRef, useState } from 'react';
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
import { ICal, IHeart, IHome, IPause, IPeople, IPlay, ISearch } from './icons';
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

function MiniPlayer({ data }: { data: AppData }) {
  const p = usePlayer();
  if (!p.cls) return null;
  const t = data.teachers.find((x) => x.id === p.cls!.teacherId);
  return (
    <div className="mini">
      <button className="mini-btn" onClick={() => p.toggle(p.cls!)} aria-label={p.playing ? 'Pause' : 'Play'}>{p.playing ? <IPause size={20} /> : <IPlay size={20} />}</button>
      <a className="mini-text" href={'#/class/' + encodeURIComponent(p.cls.id)}><b>{p.cls.title}</b><span>{t?.name}</span></a>
      <button className="mini-x" onClick={p.stop} aria-label="Close the player">×</button>
      <div className="mini-bar" style={{ width: `${(p.duration ? p.time / p.duration : 0) * 100}%` }} />
    </div>
  );
}

const TABS = [
  { id: '', label: 'Feed', icon: IHome },
  { id: 'week', label: 'This Week', icon: ICal },
  { id: 'explore', label: 'Explore', icon: ISearch },
  { id: 'resources', label: 'Resources', icon: IPeople },
  { id: 'give', label: 'Give', icon: IHeart },
];

function Shell({ data }: { data: AppData }) {
  const prefs = usePrefs();
  const hash = useHash();
  const [topic, setTopic] = useState('For You');
  const [route, ...rest] = hash.split('/');
  const arg = rest.length ? decodeURIComponent(rest.join('/')) : undefined;

  // Every hook is called before the welcome screen's early return: React needs the same hooks on every render, and
  // calling these two only after onboarding left a blank screen the moment someone finished or skipped the welcome.
  const wide = useWide();
  // On a computer a class opens over the page you were on, so that page is remembered underneath it.
  const under = useRef<{ route: string; arg?: string } | null>(null);
  if (!prefs.onboarded) {
    return <Welcome data={data} onDone={() => { setPrefs({ onboarded: true }); location.hash = '/'; }} />;
  }
  if (route !== 'class') under.current = { route, arg };
  const page = (r: string, a?: string) => <>
    {r === 'teacher' && <TeacherPage data={data} id={a || ''} />}
    {r === 'explore' && <Explore data={data} place={a} pickTopic={(t) => { setTopic(t); go('/'); }} />}
    {r === 'week' && <Week data={data} />}
    {r === 'resources' && <Resources data={data} />}
    {r === 'give' && <Give data={data} />}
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
      </div>
    );
  }
  const isFeed = route === '' || route === 'class';
  const tab = isFeed || route === 'saved' || route === 'privacy' ? '' : route === 'teacher' ? 'explore' : route === 'reader' ? 'week' : route;
  return (
    <div className="shell">
      <main className={isFeed ? 'main feed-main' : 'main'}>
        {isFeed && <Feed data={data} startId={route === 'class' ? arg : undefined} topic={topic} setTopic={setTopic} />}
        {page(route, arg)}
      </main>
      {!isFeed && <MiniPlayer data={data} />}
      {!isFeed && <InstallPrompt />}
      <nav className="nav">
        {TABS.map((t) => <a key={t.id} href={'#/' + t.id} className={t.id === tab ? 'on' : ''} aria-current={t.id === tab ? 'page' : undefined}>{<t.icon />}{t.label}</a>)}
      </nav>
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
  if (failed) return <div className="state"><h1>Can’t load classes right now</h1><p>Check your connection and try again.</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>;
  // Someone arriving at one particular class (a shared link, or the class they were in the middle of) waits the extra
  // moment for the archive when that class is in it, so the feed opens on the right card.
  const wanted = data?.older ? [(location.hash.match(/^#\/class\/(.+)/) || [])[1], Object.entries(getPrefs().positions).sort((a, b) => b[1][1] - a[1][1])[0]?.[0]].filter(Boolean).map((x) => { try { return decodeURIComponent(x as string); } catch { return x; } }) : [];
  const waiting = wanted.some((id) => !data!.classes.some((c) => c.id === id));
  if (!data || waiting) return <div className="state"><img src="./brand/sca-icon-white.png" alt="" width={96} /></div>;
  return <Safe><PlayerProvider teachers={data.teachers} classes={data.classes}><Shell data={data} /></PlayerProvider></Safe>;
}
