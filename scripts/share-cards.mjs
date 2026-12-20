// One picture per teacher for link previews (WhatsApp, Messages): 1200 x 630, in Kol SCA's colors, with the SCA seal,
// the teacher's photo and name. Every class by that teacher shares it; the class's own title is the text beside it.
// Runs after the site is built, and writes dist/cards/<teacher id>.jpg.
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import sharp from 'sharp';

const root = new URL('..', import.meta.url);
const dataFile = new URL('dist/data/app.json', root);
if (!existsSync(dataFile)) { console.log('No data yet; skipping share cards.'); process.exit(0); }
const data = JSON.parse(await readFile(dataFile, 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const seal = await sharp(new URL('public/brand/sca-icon-white.png', root).pathname).resize({ height: 120 }).png().toBuffer();
const W = 1200, H = 630, P = 300; // P: the photo's size

// Break a name over two lines when it is long, at the space nearest the middle.
function lines(name) {
  if (name.length <= 20) return [name];
  const words = name.split(' '); let best = 1, gap = Infinity;
  for (let i = 1; i < words.length; i++) { const g = Math.abs(words.slice(0, i).join(' ').length - name.length / 2); if (g < gap) { gap = g; best = i; } }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}
const initials = (name) => { const w = name.replace(/^(Rabbi Dr\.|Rabbi|Mrs\.|Ms\.|Mr\.|Dr\.|Hacham)\s+/i, '').split(/\s+/).filter(Boolean); return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };

await mkdir(new URL('dist/cards/', root), { recursive: true });
let n = 0, plain = 0;
for (const t of data.teachers) {
  if (!data.classes.some((c) => c.teacherId === t.id)) continue;
  const name = lines(t.name);
  const size = Math.max(...name.map((l) => l.length)) > 22 ? 58 : 68;
  const y0 = 300 - (name.length - 1) * (size * 0.58);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d4f86"/><stop offset="0.7" stop-color="#0b2540"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
<rect x="0" y="${H - 14}" width="${W}" height="14" fill="#f26a2e"/>
<circle cx="${W - 90 - P / 2}" cy="${H / 2 - 8}" r="${P / 2 + 10}" fill="#f26a2e"/>
<circle cx="${W - 90 - P / 2}" cy="${H / 2 - 8}" r="${P / 2}" fill="#d3e4f5"/>
<text x="${W - 90 - P / 2}" y="${H / 2 + 28}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="110" fill="#0b2540">${esc(initials(t.name))}</text>
<text x="214" y="112" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="46" fill="#ffffff">Kol SCA</text>
<text x="214" y="150" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#c9ddf0">Sephardic Community Alliance</text>
${name.map((l, i) => `<text x="72" y="${y0 + i * size * 1.16}" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="${size}" fill="#ffffff">${esc(l)}</text>`).join('\n')}
<text x="72" y="${y0 + name.length * size * 1.16 - 6}" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" fill="#a9cbea">Torah classes on kolsca.com</text>
<circle cx="96" cy="${H - 96}" r="30" fill="#f26a2e"/><path d="M86 ${H - 112} l26 16 -26 16z" fill="#0b2540"/>
<text x="144" y="${H - 86}" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="30" fill="#ffffff">Listen now</text>
</svg>`;
  const layers = [{ input: seal, left: 72, top: 60 }];
  // The teacher's own photo, cut to a circle, goes over the initials when the app has one of its own.
  const file = t.photo?.startsWith('./') ? new URL('dist/' + t.photo.slice(2), root) : null;
  if (file && existsSync(file)) {
    const mask = Buffer.from(`<svg width="${P}" height="${P}"><circle cx="${P / 2}" cy="${P / 2}" r="${P / 2}"/></svg>`);
    const face = await sharp(file.pathname).resize(P, P, { fit: 'cover', position: 'top' }).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
    layers.push({ input: face, left: W - 90 - P, top: Math.round(H / 2 - 8 - P / 2) });
  } else plain++;
  await sharp(Buffer.from(svg)).composite(layers).jpeg({ quality: 86 }).toFile(new URL(`dist/cards/${t.id}.jpg`, root).pathname);
  n++;
}
// One more, for kolsca.com itself.
{
  const big = await sharp(new URL('public/brand/sca-icon-white.png', root).pathname).resize({ height: 300 }).png().toBuffer();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d4f86"/><stop offset="0.7" stop-color="#0b2540"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/><rect x="0" y="${H - 14}" width="${W}" height="14" fill="#f26a2e"/>
<text x="72" y="250" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="120" fill="#ffffff">Kol SCA</text>
<text x="76" y="318" font-family="DejaVu Sans, Arial, sans-serif" font-size="38" fill="#c9ddf0">Sephardic Community Alliance</text>
<text x="76" y="400" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" fill="#a9cbea">Torah classes from our rabbis and teachers.</text>
<text x="76" y="446" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" fill="#a9cbea">Learn anytime, anywhere.</text>
<circle cx="96" cy="${H - 96}" r="30" fill="#f26a2e"/><path d="M86 ${H - 112} l26 16 -26 16z" fill="#0b2540"/>
<text x="144" y="${H - 86}" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="30" fill="#ffffff">kolsca.com</text>
</svg>`;
  await sharp(Buffer.from(svg)).composite([{ input: big, left: W - 90 - 308, top: Math.round(H / 2 - 158) }]).jpeg({ quality: 88 }).toFile(new URL('dist/cards/kolsca.jpg', root).pathname);
}
console.log(`✓ Share cards: ${n} teachers (${plain} without a photo show their initials)`);
