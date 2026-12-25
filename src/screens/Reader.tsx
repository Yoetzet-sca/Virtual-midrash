// The weekly Shabbat Reader: this week's divrei Torah from the shuls' newsletters. Pick the writers you want; your picks
// are remembered for next week. "Print" hands the same pieces to the device's own print screen (where Save as PDF
// lives), laid out in two columns with the writers' photos and the SCA's name at the foot of each page.
import { useEffect, useMemo, useState } from 'react';
import type { AppData, ReaderIssue, ReaderPiece, Teacher } from '../types';
import { usePrefs, setPrefs } from '../store';
import { Avatar } from '../ui';
import { IBack, IChevron } from '../icons';
import { openDoc } from '../reader';

const bare = (name: string) => name.replace(/\b(Rabbi|Mrs|Ms|Mr|Dr)\b\.?/g, ' ').replace(/A[”"]H/g, ' ').replace(/\s+/g, ' ').trim();

// The same file name the headshot step gives a person's photo (scripts/photos.mjs): their name without its title.
const photoOf = (name: string) => './people/n-' + name.toLowerCase().replace(/\b(rabbi|mrs|ms|mr|dr)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-s3.jpg';

// A writer who teaches in the app has their photo there. A writer who does not may still have a headshot from the SCA,
// saved under their exact name; if there is none, their initials.
function Face({ name, t, size }: { name: string; t?: Teacher; size: number }) {
  const [bad, setBad] = useState(false);
  if (t?.photo) return <Avatar t={t} size={size} />;
  const w = bare(name).split(' ').filter((x) => /^[A-Za-z]/.test(x));
  return (
    <span className="avatar r-initials" style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden="true">
      {w.length ? (w[0][0] + w[w.length - 1][0]).toUpperCase() : ''}
      {!bad && <img src={photoOf(name)} alt="" loading="lazy" onError={() => setBad(true)} />}
    </span>
  );
}

export function Reader({ data }: { data: AppData }) {
  const prefs = usePrefs();
  const [issue, setIssue] = useState<ReaderIssue | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch('./data/reader.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject())).then(setIssue).catch(() => setFailed(true));
  }, []);
  // A writer who also teaches in the app gets the same photo they have there. Only an exact name counts.
  const teacher = useMemo(() => { const m = new Map(data.teachers.map((t) => [t.name, t])); return (name: string) => m.get(name); }, [data.teachers]);
  const writers = useMemo(() => (issue ? [...new Set(issue.sections.flatMap((s) => s.pieces.map((p) => p.writer)))] : []), [issue]);
  // No picks saved: start from the teachers this person follows if any of them wrote this week, otherwise everyone.
  const picked = useMemo(() => {
    if (prefs.reader) return new Set(prefs.reader);
    const followed = writers.filter((w) => { const t = teacher(w); return t && prefs.following.includes(t.id); });
    return new Set(followed.length ? followed : writers);
  }, [prefs.reader, prefs.following, writers, teacher]);
  const set = (names: string[], on: boolean) => { const next = new Set(picked); names.forEach((n) => (on ? next.add(n) : next.delete(n))); setPrefs({ reader: [...next] }); };

  if (failed) return <div className="page"><header className="page-head"><a className="round line" href="#/week" aria-label="Back"><IBack size={22} /></a></header><div className="page-body"><h1>Shabbat Reader</h1><p className="muted">This week’s reader is not out yet.</p></div></div>;
  if (!issue) return <div className="page"><div className="page-body"><p className="muted">Opening the reader…</p></div></div>;

  const mine = issue.sections.map((s) => ({ ...s, pieces: s.pieces.filter((p) => picked.has(p.writer)) })).filter((s) => s.pieces.length);
  const count = mine.reduce((n, s) => n + s.pieces.length, 0);
  const piece = (p: ReaderPiece, shul?: string) => (
    <article key={p.id} className="r-piece">
      <h3>{p.title}</h3>
      <div className="r-by"><Face name={p.writer} t={teacher(p.writer)} size={46} /><span><b>{p.writer}</b>{(p.note || shul) && <small>{[p.note, shul].filter(Boolean).join(' · ')}</small>}</span></div>
      <div className="r-text" dangerouslySetInnerHTML={{ __html: p.html }} />
    </article>
  );
  return (
    <div className="page reader">
      <header className="page-head r-hide"><a className="round line" href="#/week" aria-label="Back"><IBack size={22} /></a></header>
      <div className="page-body">
        <div className="r-mast">
          <img src="./brand/sca-logo.png" alt="Sephardic Community Alliance" />
          <h1>{issue.title}</h1>
          <p>{issue.label}</p>
        </div>

        {writers.length > 0 && <section className="r-pick r-hide" aria-label="Choose your writers">
          <div className="spread"><div className="label">CHOOSE YOUR WRITERS</div><span className="row-gap"><button className="textlink" onClick={() => set(writers, true)}>All</button><button className="textlink" onClick={() => set(writers, false)}>None</button></span></div>
          {issue.sections.map((s) => {
            const names = [...new Set(s.pieces.map((p) => p.writer))];
            const all = names.every((n) => picked.has(n));
            return (
              <div key={s.name} className="r-shul">
                <button className="r-shul-name" aria-pressed={all} onClick={() => set(names, !all)}><span className={'r-box' + (all ? ' on' : '')} />{s.name}</button>
                {names.map((n) => {
                  const on = picked.has(n); const titles = s.pieces.filter((p) => p.writer === n).map((p) => p.title);
                  return <button key={n} className={'r-writer' + (on ? ' on' : '')} aria-pressed={on} onClick={() => set([n], !on)}><Face name={n} t={teacher(n)} size={40} /><span><b>{n}</b><small>{titles.join(' · ')}</small></span><span className={'r-box' + (on ? ' on' : '')} /></button>;
                })}
              </div>
            );
          })}
          <p className="muted small">Your picks are remembered for next week. {issue.closing?.length ? 'Every reader closes with ' + issue.closing.flatMap((s) => s.pieces.map((p) => p.title)).slice(-2).join(' and ') + '.' : ''}</p>
          <button className="btn wide" disabled={!count} onClick={() => window.print()}>Print my reader · {count} {count === 1 ? 'piece' : 'pieces'}</button>
          <p className="muted tiny center">Opens your device’s print screen. To keep a copy, choose “Save as PDF” there.</p>
        </section>}

        <div className="r-body">
          {count === 0 && writers.length > 0 && <p className="muted r-hide">Pick at least one writer above.</p>}
          {mine.map((s) => <section key={s.name}><h2>{s.name}</h2>{s.pieces.map((p) => piece(p, s.name))}</section>)}
          {(issue.closing || []).map((s) => <section key={s.name}><h2>{s.name}</h2>{s.pieces.map((p) => piece(p))}</section>)}
        </div>
        {!!issue.letters?.length && (
          <section className="r-letters r-hide" aria-label="Newsletters not in this reader">
            <div className="label">ALSO THIS WEEK</div>
            {issue.letters.map((l) => (
              <div key={l.shul} className="r-letter">
                <button onClick={() => (l.file ? openDoc({ title: l.shul, by: l.title, file: l.file, url: l.url }) : window.open(l.url, '_blank', 'noopener'))}>
                  <span><b>{l.shul}</b><small>{l.title}</small>{!!l.inside?.length && <small className="r-inside">{l.inside.join(' · ')}</small>}{!l.file && <small>Opens on the shul’s own site</small>}</span>
                  <IChevron />
                </button>
                {(l.more || []).map((m) => <a key={m.url} className="textlink" href={m.url} target="_blank" rel="noopener">{m.label} ↗</a>)}
              </div>
            ))}
          </section>
        )}
        <p className="r-credit">Each piece is reproduced as its shul printed it. Sephardic Community Alliance · kolsca.com</p>
      </div>
    </div>
  );
}
