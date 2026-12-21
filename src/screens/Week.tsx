import { useMemo, useState } from 'react';
import { useTimely } from '../timely';
import type { AppData, WeeklyClass } from '../types';
import { usePrefs } from '../store';
import { ClassRow, CodeBox, ErubCard, useUnlocked } from '../ui';
import { resourceLine, shareLink } from '../util';
import { IBack, IChevron, IShare } from '../icons';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// A calendar file for a weekly class: every week at that time, New York time, an hour long. Null when the day or time
// cannot be read.
function calendarFile(w: WeeklyClass, who: string) {
  const day = DAYS.indexOf(w.day.slice(0, 3));
  const m = /(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m/i.exec(w.time);
  if (day < 0 || !m) return '';
  const hour = (Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0), min = Number(m[2] || 0);
  const d = new Date(); d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7));
  const two = (n: number) => String(n).padStart(2, '0');
  const at = (h: number) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}T${two(h)}${two(min)}00`;
  const clean = (t: string) => t.replace(/[\\;,]/g, ' ').replace(/\s+/g, ' ').trim();
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kol SCA//EN', 'BEGIN:VEVENT', `UID:${clean(w.title).replace(/\W+/g, '-')}-${w.day}@kolsca.com`, `DTSTAMP:${at(hour)}Z`,
    `DTSTART;TZID=America/New_York:${at(hour)}`, `DTEND;TZID=America/New_York:${at(Math.min(23, hour + 1))}`, ...(w.through && w.through !== w.from ? [`RRULE:FREQ=WEEKLY;UNTIL=${w.through.replace(/-/g, '')}T235959Z`] : w.from ? [] : ['RRULE:FREQ=WEEKLY']), `SUMMARY:${clean(w.title)}${who ? ' — ' + clean(who) : ''}`,
    `DESCRIPTION:${clean(w.mode === 'zoom' ? 'On Zoom.' : w.mode === 'both' ? 'In person and on Zoom.' : 'In person.')} Details: https://kolsca.com/#/week/schedule`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(text);
}

function LiveClass({ w, data }: { w: WeeklyClass; data: AppData }) {
  const { code } = usePrefs();
  const zoom = useUnlocked(w.lockedZoom);
  const address = useUnlocked(w.lockedAddress);
  const teacher = data.teachers.find((t) => t.id === w.teacherId);
  const locked = (w.lockedZoom && !zoom) || (w.lockedAddress && !address);
  const place = address || w.location;
  // No street address on screen (locked, or simply not listed): offer to text for it.
  const contact = data.links.addressContact;
  const needsAddress = w.mode !== 'zoom' && !/\d/.test(place);
  const who = teacher?.name || w.teacherName;
  const ask = contact ? `sms:${contact.sms}?&body=${encodeURIComponent(`Hi, can I please get the address for ${w.title}${who ? ' with ' + who : ''} on ${w.day} at ${w.time}? Thank you!`)}` : '';
  // A Zoom class with no link on show: ask the organizer for it by text.
  const wantsLink = w.mode !== 'inperson' && !zoom && !!contact;
  const askLink = contact ? `sms:${contact.sms}?&body=${encodeURIComponent(`Hi, can I please get the Zoom link for ${w.title}${who ? ' with ' + who : ''} on ${w.day} at ${w.time}? Thank you!`)}` : '';
  const ics = calendarFile(w, who);
  return (
    <div className="panel col">
      <div className="spread"><strong className="time">{w.time} <small className="tz">ET</small></strong><span className="badge">{w.mode === 'zoom' ? 'ZOOM' : w.mode === 'both' ? 'IN PERSON + ZOOM' : 'IN PERSON'}</span></div>
      <div>
        <div className="panel-title">{w.title}</div>
        {(teacher || w.teacherName) && (teacher ? <a className="panel-sub link" href={'#/teacher/' + teacher.id}>{teacher.name}</a> : <div className="panel-sub">{w.teacherName}</div>)}
        {place && <div className="muted small">{place}</div>}
        {w.lockedAddress && !address && <div className="muted small">Address is locked</div>}
      </div>
      {locked && !code && <CodeBox data={data} what={w.lockedAddress ? 'the address' : 'the Zoom link'} />}
      <div className="actions">
        {needsAddress && contact && <a className="btn small grow" href={ask}>Text for address</a>}
        {zoom && <a className="btn small grow" href={zoom} target="_blank" rel="noreferrer">Join on Zoom</a>}
        {wantsLink && <a className="btn small grow" href={askLink}>Text for the Zoom link</a>}
        {w.mode !== 'zoom' && place && !needsAddress && (!w.lockedAddress || address) && <a className={'btn small grow' + (zoom ? ' ghost' : '')} href={'https://maps.google.com/?q=' + encodeURIComponent(place.replace(/\s*·\s*/g, ', '))} target="_blank" rel="noreferrer">Get directions</a>}
        {ics && <a className="btn small ghost" href={ics} download={w.title.replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '-') + '.ics'}>Add to calendar</a>}
        <button className="round line" aria-label="Share this class" onClick={() => shareLink(`${w.title} — ${w.day} ${w.time}`, '/week/schedule')}><IShare size={20} /></button>
      </div>
    </div>
  );
}

// A scheduled class shows only on its weekday, and only within the dates entered for it in the staff sheet.
const runsOn = (w: WeeklyClass, d: { key: string; name: string }) => w.day === d.name && (!w.from || (w.from <= d.key && d.key <= (w.through || w.from)));

function nextDays(n: number) {
  const now = new Date();
  return Array.from({ length: n }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i); return { key: iso(d), date: d, name: DAYS[d.getDay()] }; });
}

// The day-by-day schedule of live classes. Reached from This Week, and only offered there when there is something in it.
function Schedule({ data }: { data: AppData }) {
  const days = useMemo(() => nextDays(7).filter((d) => data.schedule.weekly.some((w) => runsOn(w, d))), [data]);
  const [sel, setSel] = useState(days[0]?.key || '');
  const day = days.find((d) => d.key === sel) || days[0];
  const classes = day ? data.schedule.weekly.filter((w) => runsOn(w, day)) : [];
  const notices = day ? data.schedule.notices.filter((n) => n.date === day.key) : [];
  const today = iso(new Date());
  return (
    <div className="page">
      <div className="head"><a className="round" href="#/week" aria-label="Back to This Week"><IBack /></a><div><h1>Scheduled classes</h1><p className="muted">Live classes in the next seven days</p></div></div>
      {days.length === 0 && <div className="none-found" role="status"><h2>No classes are scheduled this week.</h2><a className="btn small" href="#/week">See what’s new this week</a></div>}
      {days.length > 0 && <div className="days" style={{ gridTemplateColumns: `repeat(${Math.min(days.length, 5)}, minmax(0, 1fr))` }}>
        {days.map((d) => (
          <button key={d.key} className={'day' + (d.key === day.key ? ' on' : '')} aria-pressed={d.key === day.key} onClick={() => setSel(d.key)}>
            <span>{d.key === today ? 'TODAY' : d.name.toUpperCase()}</span><b>{d.date.getDate()}</b>
          </button>
        ))}
      </div>}
      {notices.map((n, i) => (
        <div key={i}>
          {n.dedication && <div className="dedication"><span className="label">{day.key === today ? 'TODAY’S' : 'THE DAY’S'} CLASSES ARE DEDICATED</span><b>{n.dedication}</b></div>}
          {n.text && <div className="notice">{n.text}</div>}
        </div>
      ))}
      {classes.map((w, i) => <LiveClass key={day.key + i} w={w} data={data} />)}
    </div>
  );
}

// This Week fills itself: what was posted in the last seven days, the parasha and what is coming up, all from the
// classes themselves. The schedule of live classes is one entry on it, and appears only when someone has entered
// classes with dates that cover this week — so nothing here can go out of date by being left alone.
export function Week({ data, place = '', pickTopic }: { data: AppData; place?: string; pickTopic: (t: string) => void }) {
  const timely = useTimely(data);
  const [open, setOpen] = useState<string[]>([]);
  const week = useMemo(() => {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const now = new Date(), today = iso(now);
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
    const by = new Map<string, { key: string; label: string; list: typeof data.classes }>();
    for (const c of [...data.classes].sort((a, b) => b.date.localeCompare(a.date))) {
      const d = new Date(c.date); if (d.getTime() < start || d.getTime() > now.getTime() + 86400000) continue;
      const key = iso(d), days = Math.round((new Date(today + 'T12:00:00').getTime() - new Date(key + 'T12:00:00').getTime()) / 86400000);
      if (!by.has(key)) by.set(key, { key, label: days <= 0 ? 'TODAY' : days === 1 ? 'YESTERDAY' : names[d.getDay()].toUpperCase(), list: [] });
      by.get(key)!.list.push(c);
    }
    return [...by.values()];
  }, [data]);
  const live = useMemo(() => { const days = nextDays(7); return days.flatMap((d) => data.schedule.weekly.filter((w) => runsOn(w, d)).map((w) => ({ w, d }))); }, [data]);
  if (place === 'schedule') return <Schedule data={data} />;
  const teacher = (id: string) => data.teachers.find((t) => t.id === id);
  const total = week.reduce((n, g) => n + g.list.length, 0);
  const today = iso(new Date());
  const notices = data.schedule.notices.filter((n) => n.date === today);
  return (
    <div className="page">
      <div className="head"><div><h1>This Week</h1><p className="muted">What’s new, and what’s coming up</p></div><img className="sca" src="./brand/sca-icon-white.png" alt="Sephardic Community Alliance" /></div>
      {notices.map((n, i) => (
        <div key={i}>
          {n.dedication && <div className="dedication"><span className="label">TODAY’S CLASSES ARE DEDICATED</span><b>{n.dedication}</b></div>}
          {n.text && <div className="notice">{n.text}</div>}
        </div>
      ))}
      {timely.length > 0 && <>
        <div className="label">RIGHT NOW</div>
        {timely.map((x) => (
          <button key={x.id} className="panel live" onClick={() => pickTopic(x.id)}><span><b>{x.label}</b><span className="muted small">{x.ids.size.toLocaleString()} {x.ids.size === 1 ? 'class' : 'classes'}</span></span><IChevron /></button>
        ))}
      </>}
      {live.length > 0 && (
        <a className="panel live blue" href="#/week/schedule">
          <span><span className="label light">LIVE CLASSES</span><b>Scheduled classes</b><span className="muted small">{live.length} in the next seven days · next: {live[0].d.key === today ? 'today' : live[0].d.name} {live[0].w.time}, {live[0].w.title}</span></span><IChevron />
        </a>
      )}
      <div className="label">NEW THIS WEEK{total ? ' · ' + total.toLocaleString() + (total === 1 ? ' CLASS' : ' CLASSES') : ''}</div>
      {total === 0 && <p className="muted">Nothing new in the last seven days. <a href="#/">See the newest classes</a>.</p>}
      {week.map((g) => {
        const all = open.includes(g.key), shown = all ? g.list : g.list.slice(0, 3);
        return (
          <div key={g.key} className="wk-day">
            <div className="wk-day-h"><b>{g.label}</b><span className="muted small">{g.list.length} {g.list.length === 1 ? 'class' : 'classes'}</span></div>
            <div className="rows">{shown.map((c) => <ClassRow key={c.id} c={c} teacher={teacher(c.teacherId)} />)}</div>
            {g.list.length > 3 && <button className="textlink" aria-expanded={all} onClick={() => setOpen(all ? open.filter((k) => k !== g.key) : [...open, g.key])}>{all ? 'Show fewer' : `Show all ${g.list.length}`}</button>}
          </div>
        );
      })}
      {data.reader && (
        <a className="r-card" href="#/reader">
          <span><b>Shabbat Reader</b><small>{data.reader.label} · {data.reader.pieces} divrei Torah from our shuls. Pick your writers and print.</small></span>
          <IChevron />
        </a>
      )}
      {data.erub.length > 0 && <ErubCard erub={data.erub} />}
      <a className="panel live" href="#/resources"><span><strong>Community resources</strong><span className="muted small">{resourceLine(data)}</span></span><span aria-hidden="true">›</span></a>
      {data.links.newsletter && (
        <a className="panel live blue" href={data.links.newsletter} target="_blank" rel="noreferrer">
          <span><span className="label light">EVERY FRIDAY</span><b>Read this week’s newsletter</b></span><IChevron />
        </a>
      )}
      {(data.links.connect || []).length > 0 && <>
        <div className="label">STAY CONNECTED</div>
        {data.links.connect!.map((l) => (
          <a key={l.url} className="panel live" href={l.url} target="_blank" rel="noreferrer"><span><b>{l.label}</b><span className="muted small">{l.note}</span></span><IChevron /></a>
        ))}
      </>}
    </div>
  );
}
