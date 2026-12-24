import { useState } from 'react';
import type { AppData } from '../types';
import { usePrefs, setPrefs, toggleIn } from '../store';
import { Avatar, Chips, ClassRow, DocRow } from '../ui';
import { matchesTopic, shareLink } from '../util';
import { IBack, IShare } from '../icons';

export function TeacherPage({ data, id }: { data: AppData; id: string }) {
  const prefs = usePrefs();
  const [topic, setTopic] = useState('All');
  const [allDocs, setAllDocs] = useState(false);
  const docs = (data.docs || []).filter((d) => d.teacherId === id);
  const [count, setCount] = useState(40); // classes shown; a teacher can have thousands
  const t = data.teachers.find((x) => x.id === id);
  if (!t) return <div className="page"><h1>Teacher not found</h1><a className="btn" href="#/explore">Browse teachers</a></div>;
  // A show's page lists every episode, including the ones that are also filed under the guest who gave them.
  const classes = data.classes.filter((c) => c.teacherId === id || c.show === id || c.also?.includes(id));
  const topics = ['All', ...data.topics.filter((k) => classes.some((c) => c.topic === k))];
  const shown = classes.filter((c) => topic === 'All' || matchesTopic(c.topic, topic));
  const live = data.schedule.weekly.filter((w) => w.teacherId === id);
  const following = prefs.following.includes(id);
  const hidden = prefs.hidden.includes(id);
  return (
    <div className="page flush">
      <div className="page-body top">
        <div className="spread">
          <button className="round line" onClick={() => history.back()} aria-label="Back"><IBack size={22} /></button>
          <button className="round line" onClick={() => shareLink(t.name + ' on Kol SCA', '/teacher/' + id)} aria-label="Share this page"><IShare size={20} /></button>
        </div>
        <div className="who"><Avatar t={t} size={104} ring /><h1>{t.name}</h1></div>
        {t.affiliations.length > 0 && (
          <div className="chips wrap">{t.affiliations.map((a) => <a key={a} className="chip outline" href={'#/explore/' + encodeURIComponent(a)}>{a}</a>)}</div>
        )}
        {t.title && <p className="italic">{t.title}</p>}
        {t.bio && <p className="muted">{t.bio}</p>}
        <div className="t-follow">
          <button className={'btn wide' + (following ? ' ghost' : '')} aria-pressed={following} onClick={() => setPrefs({ following: toggleIn(prefs.following, id) })}>{following ? 'Following' : '+ Follow'}</button>
        </div>
{hidden
          ? <div className="notice spread"><span>Hidden from your feed.</span><button className="btn small" onClick={() => setPrefs({ hidden: prefs.hidden.filter((x) => x !== id) })}>Show again</button></div>
          : <p className="muted small">Follow to put {t.name}’s new classes at the top of your feed. <button className="textlink" onClick={() => setPrefs({ hidden: [...prefs.hidden, id], following: prefs.following.filter((x) => x !== id) })}>Hide from my feed</button></p>}

        {live.length > 0 && <>
          <div className="label">LIVE EVERY WEEK</div>
          {live.map((w, i) => (
            <a key={i} className="panel live" href="#/week">
              <span><strong className="accent">{w.day} · {w.time}</strong><b>{w.title}</b><span className="muted small">{w.mode === 'zoom' ? 'On Zoom' : w.location}{w.mode === 'both' ? ' · and on Zoom' : ''}</span></span>
              <span className="pill">Details</span>
            </a>
          ))}
        </>}

        <div className="label">RECORDED CLASSES</div>
        {classes.length === 0 ? <p className="muted">No recorded classes yet.</p> : <>
          {topics.length > 2 && <Chips items={topics.map((k) => ({ id: k, label: k }))} value={topic} onPick={setTopic} />}
          <div className="rows">{shown.slice(0, count).map((c) => <ClassRow key={c.id} c={c} showTeacher={!!t.show && c.teacherId !== id} teacher={t.show && c.teacherId !== id ? data.teachers.find((x) => x.id === c.teacherId) : undefined} />)}</div>
          {!!data.older && <p className="muted small">Loading older classes…</p>}
          {shown.length > count && <button className="btn wide ghost" style={{ marginTop: 12 }} onClick={() => setCount(count + 60)}>Show older classes ({shown.length - count} more)</button>}
        </>}

        {docs.length > 0 && <>
          <div className="label">WRITTEN TORAH · {docs.length}</div>
          <div className="rows">{docs.slice(0, allDocs ? docs.length : 4).map((d) => <DocRow key={d.id} d={d} />)}</div>
          {!allDocs && docs.length > 4 && <button className="btn wide ghost" style={{ marginTop: 12 }} onClick={() => setAllDocs(true)}>Show all {docs.length}</button>}
        </>}
      </div>
    </div>
  );
}
