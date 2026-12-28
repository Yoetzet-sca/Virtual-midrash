// Prints, for the SCA to look over, how many classes the live app holds for each teacher from each source.
// Reads the published class list; changes nothing.
const a = await (await fetch('https://kolsca.com/data/app.json')).json();
// The older classes are published in a second file.
try { a.classes.push(...((await (await fetch('https://kolsca.com/data/older.json')).json()).classes || [])); } catch (e) { console.log('older.json: ' + e.message); }
const T = new Map(a.teachers.map((t) => [t.id, t]));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const NAMES = { yt: 'YouTube', ig: 'Instagram', old: 'Old Virtual Midrash archive', sp: 'Spotify', bh: 'birkathatorah.com', gd: 'Google Drive', by: 'bneiyitzhak.com' };
const source = (c) => {
  const p = String(c.id).split(':')[0];
  if (NAMES[p]) return NAMES[p];
  const h = host(c.audioUrl) || host(c.link);
  if (/soundcloud/.test(h)) return 'SoundCloud';
  if (/anchor\.fm|spotify/.test(h)) return 'Podcast feed (Spotify for Creators)';
  return `Podcast feed (${h || 'other'})`;
};
const rows = new Map();
for (const c of a.classes) {
  const t = T.get(c.teacherId) || { name: c.teacherId };
  const via = c.show && c.show !== c.teacherId ? (T.get(c.show)?.name || c.show) : '';
  const k = [c.teacherId, source(c), via].join('\t');
  const r = rows.get(k) || rows.set(k, { name: t.name, aff: (t.affiliations || []).join('; '), title: t.title || '', source: source(c), via, n: 0, first: '9', last: '' }).get(k);
  r.n++;
  const d = String(c.date || '').slice(0, 10);
  if (d >= '1990') { if (d < r.first) r.first = d; if (d > r.last) r.last = d; }
}
console.log(`TOTAL\t${a.teachers.length}\t${a.classes.length}\t${a.generatedAt}`);
for (const r of rows.values()) console.log(['ROW', r.name, r.aff, r.title, r.source, r.via, r.n, r.first === '9' ? '' : r.first, r.last].join('\t'));
for (const t of a.teachers) if (![...rows.values()].some((r) => r.name === t.name)) console.log(['ROW', t.name, (t.affiliations || []).join('; '), t.title || '', '(no classes)', '', 0, '', ''].join('\t'));
