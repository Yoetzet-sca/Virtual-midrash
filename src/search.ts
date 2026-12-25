// Search that forgives spelling. Hebrew words get written many ways in English
// (Perasha / Parsha / Parashat, Bekhorot / Bechoros, Vayesse / Vayetze), so words are compared
// by their consonant "skeleton" as well as letter for letter.
const WORDS: Record<string, string> = {
  parsha: 'perasha', parasha: 'perasha', parashat: 'perasha', perashat: 'perasha', parshat: 'perasha', parshas: 'perasha', parashah: 'perasha', perashah: 'perasha', sedra: 'perasha',
  shabbos: 'shabbat', shabat: 'shabbat', halacha: 'halakha', halachah: 'halakha', halakhah: 'halakha', halachot: 'halakha', halakhot: 'halakha',
  gemora: 'gemara', gemarah: 'gemara', talmud: 'gemara', mishnah: 'mishna', mishnayot: 'mishna',
  chanukah: 'hanukkah', chanuka: 'hanukkah', hanukah: 'hanukkah', hanuka: 'hanukkah', pesach: 'pesah', passover: 'pesah',
  basra: 'batra', kesubos: 'ketubot', kesubot: 'ketubot', taanis: 'taanit', bereishis: 'bereshit', breishis: 'bereshit', megilla: 'megillah', megila: 'megillah', sukka: 'sukkah',
  erubim: 'eruvin', erubin: 'eruvin', eiruvin: 'eruvin', beisah: 'betzah', beitzah: 'betzah', besah: 'betzah', beitza: 'betzah',
  shavuot: 'shabuot', shavuos: 'shabuot', succot: 'sukkot', sukkos: 'sukkot', succos: 'sukkot', succah: 'sukkah', tanach: 'tanakh',
};

export const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`"“”״׳]/g, '').replace(/[^a-z0-9֐-׿]+/g, ' ').trim();

export function skeleton(word: string) {
  let t = WORDS[word] || word;
  if (/[֐-׿]/.test(t) || /^\d/.test(t)) return t;
  t = t.replace(/os$/, 'ot').replace(/ch|kh/g, 'h').replace(/tz|ts|ss|z/g, 's').replace(/ph/g, 'f').replace(/ck|q/g, 'k').replace(/w/g, 'v').replace(/b/g, 'v');
  t = t.replace(/(.)\1+/g, '$1'); // doubled letters first, so "bava" keeps both its v's
  return t[0] + t.slice(1).replace(/[aeiou]/g, '');
}

// Two spellings of one word: the same consonants, the same opening sound and about the same length.
// Consonants alone are not enough: "Vayesse" and "Buys" share theirs.
const opening = (w: string) => (WORDS[w] || w).replace(/^(ch|kh)/, 'h').replace(/^(tz|ts)/, 's')[0];
// A final h comes and goes (Sara / Sarah, Teruma / Terumah, Vayishlah / Vayishlach), so it is ignored here.
const ends = (w: string) => { const s = skeleton(w); return s.length > 2 ? s.replace(/h$/, '') : s; };
export const sameWord = (a: string, b: string) => a === b || (ends(a) === ends(b) && ends(a).length >= 2 && opening(a) === opening(b) && Math.abs((WORDS[a] || a).length - (WORDS[b] || b).length) <= 3);

export function matches(query: string, text: string) {
  const q = fold(query).split(' ').filter(Boolean);
  if (!q.length) return false;
  const plain = fold(text);
  const words = plain.split(' ');
  return q.every((token) => {
    // A number must be that page, not part of a longer number: "8" finds "8" and "8a" but not "18" or "80".
    if (/^\d/.test(token)) return words.some((w) => w === token || (w.startsWith(token) && /^[ab]$/.test(w.slice(token.length))));
    if (plain.includes(token)) return true;
    const sk = skeleton(token);
    // Another spelling of the word, or the start of a longer word while it is still being typed.
    return words.some((w) => sameWord(token, w) || (sk.length >= 3 && w.length > token.length && opening(token) === opening(w) && [-1, 0, 1, 2].some((d) => skeleton(w.slice(0, token.length + d)) === sk)));
  });
}

// Stricter, for names the app looks up by itself (this week's perasha, a holiday): every word of the name must be in the
// title as a whole word, in some spelling. No part-words: "Vayesse" must not find "Vayishlah".
export function namesIt(name: string, title: string) {
  const want = fold(name).split(' ').filter(Boolean);
  const have = fold(title).split(' ').filter(Boolean);
  return want.length > 0 && want.every((n) => have.some((w) => sameWord(n, w)));
}

// ---- Searching thousands of classes quickly -------------------------------------------------------
// Comparing every search word with every word of every title on each keystroke was slow once the app held the whole
// archive. Titles reuse a few thousand distinct words, so each search word is compared once with that vocabulary,
// and each class is then only asked "do you contain one of these words?".
export type Index = { docs: string[][]; vocab: string[] };
export function buildIndex(texts: string[]): Index {
  const docs = texts.map((x) => fold(x).split(' ').filter(Boolean));
  return { docs, vocab: [...new Set(docs.flat())] };
}
const typed = (token: string, w: string) => {
  if (w.includes(token) || sameWord(token, w)) return true;
  const sk = skeleton(token);
  return sk.length >= 3 && w.length > token.length && opening(token) === opening(w) && [-1, 0, 1, 2].some((d) => skeleton(w.slice(0, token.length + d)) === sk);
};
// The positions of the texts that match. `whole` is the strict rule used for names the app looks up itself (namesIt).
export function searchIndex(ix: Index, query: string, whole = false): number[] {
  const tokens = fold(query).split(' ').filter(Boolean);
  if (!tokens.length) return [];
  const tests = tokens.map((token) => {
    if (!whole && /^\d/.test(token)) return (words: string[]) => words.some((w) => w === token || (w.startsWith(token) && /^[ab]$/.test(w.slice(token.length))));
    const hits = new Set(ix.vocab.filter((w) => (whole ? sameWord(token, w) : typed(token, w))));
    return (words: string[]) => words.some((w) => hits.has(w));
  });
  const out: number[] = [];
  ix.docs.forEach((words, i) => { if (tests.every((f) => f(words))) out.push(i); });
  return out;
}

// ---- The 54 parashiyot ---------------------------------------------------------------------------------
// Each has one id and the ways its name gets spelled. A search that is exactly a parasha's name finds the classes
// whose titles name that parasha as whole words, and nothing else: "Vayehi" must not bring up "Vayakhel". The first
// spelling is the community's. Other spellings of the same word (ch / kh / h, tz / s, b / v, a final h) are recognised
// without being listed; the ones marked exact are names that would otherwise be mistaken for another parasha.
export type Parasha = { id: string; names: string[]; exact?: boolean };
const P = (id: string, names: string, exact = false): Parasha => ({ id, names: names.split('|'), exact });
export const PARASHIYOT: Parasha[] = [
  P('bereshit', 'Beresheet|Bereshit|Bereishit'), P('noah', 'Noah|Noach'), P('lech-lecha', 'Lech Lecha|Lekh Lekha|Lech-Lecha'), P('vayera', 'Vayera|Vayeira', true), P('hayei-sara', 'Hayei Sara|Chayei Sarah|Haye Sarah|Chaye Sara'),
  P('toledot', 'Toledot|Toldot'), P('vayesse', 'Vayesse|Vayetzei|Vayetze|Vayese|Vayeitzei', true), P('vayishlah', 'Vayishlah|Vayishlach', true), P('vayesheb', 'Vayesheb|Vayeshev|Vayeishev', true), P('mikess', 'Mikess|Miketz|Mikes|Mikeitz'), P('vayigash', 'Vayigash', true), P('vayehi', 'Vayehi|Vayechi|Vayhi|Vaychi', true),
  P('shemot', 'Shemot|Shemos', true), P('vaera', 'Vaera|Va\u2019era|Vaeira', true), P('bo', 'Bo', true), P('beshalah', 'Beshalah|Beshalach'), P('yitro', 'Yitro|Yisro'), P('mishpatim', 'Mishpatim', true), P('teruma', 'Teruma|Terumah'), P('tessave', 'Tessave|Tetzaveh|Tesave|Tetsaveh|Tessaveh'),
  P('ki-tisa', 'Ki Tisa|Ki Tissa|Ki Sisa', true), P('vayakhel', 'Vayakhel|Vayakel|Vayaqhel', true), P('pekudei', 'Pekudei|Pekude|Pikudei'),
  P('vayikra', 'Vayikra|Vayiqra', true), P('sav', 'Sav|Tzav|Tsav', true), P('shemini', 'Shemini|Shmini', true), P('tazria', 'Tazria|Tazria'), P('mesora', 'Mesora|Metzora|Metsora|Mesorah'), P('aharei-mot', 'Aharei Mot|Acharei Mot|Ahare Mot|Achrei Mot'), P('kedoshim', 'Kedoshim'), P('emor', 'Emor', true), P('behar', 'Behar', true), P('behukotai', 'Behukotai|Bechukotai|Behukotay'),
  P('bemidbar', 'Bemidbar|Bamidbar', true), P('naso', 'Naso|Nasso', true), P('behaalotekha', 'Behaalotekha|Behaalotcha|Behaalotecha|Beha\u2019alotcha'), P('shelah', 'Shelah|Shelach|Shlach|Shelah Lecha', true), P('korah', 'Korah|Korach', true), P('hukat', 'Hukat|Chukat|Hukkat'), P('balak', 'Balak|Balaq', true), P('pinehas', 'Pinehas|Pinchas|Pinhas'), P('matot', 'Matot|Mattot', true), P('masei', 'Masei|Mase|Masse|Masei', true),
  P('debarim', 'Debarim|Devarim', true), P('vaethanan', 'Vaethanan|Vaetchanan|Va\u2019ethanan'), P('ekeb', 'Ekeb|Eikev|Ekev', true), P('reeh', 'Reeh|Re\u2019eh|Ree', true), P('shofetim', 'Shofetim|Shoftim'), P('ki-tesse', 'Ki Tesse|Ki Teitzei|Ki Tetze|Ki Tetzei|Ki Tese|Ki Tetse|Ki Teitze|Ki Tetsei', true), P('ki-tabo', 'Ki Tabo|Ki Tavo', true), P('nissabim', 'Nissabim|Nitzavim|Nisabim|Nitsavim'), P('vayelech', 'Vayelech|Vayeilech|Vayelekh', true), P('haazinu', 'Haazinu|Ha\u2019azinu'), P('vezot-haberakha', 'Vezot Haberakha|Vezot Haberakhah|Vezot Habracha|Vezot Haberacha|Zot Haberakha'),
];
const pWords = PARASHIYOT.map((p) => ({ p, names: p.names.map((n) => fold(n).split(' ')) }));
const same = (exact: boolean | undefined, a: string, b: string) => (exact ? a === b : sameWord(a, b));
const INTRO = new Set(['perasha', 'parashas', 'parashiyot', 'sidra']);
// The parasha a search names, when it names exactly one and nothing more ("Vayehi", "Parashat Ki Tisa").
export function parashaQuery(query: string): Parasha | null {
  const q = fold(query).split(' ').filter(Boolean).filter((w) => !INTRO.has(WORDS[w] || w));
  if (!q.length || q.length > 3) return null;
  const hits = pWords.filter(({ p, names }) => names.some((n) => n.length === q.length && n.every((w, i) => same(true, w, q[i]) || (!p.exact && sameWord(w, q[i])))));
  // An exact spelling wins over a look-alike (Ki Tisa over Ki Tesse).
  const exact = hits.filter(({ names }) => names.some((n) => n.length === q.length && n.every((w, i) => w === q[i])));
  const pick = exact.length === 1 ? exact : hits;
  return pick.length === 1 ? pick[0].p : null;
}
// Whether a title (as folded words) names this parasha: all the words of one of its spellings, in a row.
export function titleNamesParasha(words: string[], p: Parasha): boolean {
  const names = pWords.find((x) => x.p === p)!.names;
  return names.some((n) => { for (let i = 0; i + n.length <= words.length; i++) if (n.every((w, k) => same(p.exact, w, words[i + k]))) return true; return false; });
}

// A search opened in the feed gets its own chip. When it is the same thing as one of the timely chips ("vayehi" and
// "Parasha: Vayehi", or a fast day searched by name), the timely chip is left out so the row does not say it twice.
export function sameAsSearch(label: string, topic: string): boolean {
  if (!topic.startsWith('q:')) return false;
  const q = topic.slice(2).trim().toLowerCase(), l = label.replace(/^P[ae]rasha:\s*/i, '').trim().toLowerCase();
  if (!q) return false;
  if (q === l) return true;
  const a = parashaQuery(q), b = parashaQuery(l);
  return !!a && !!b && a === b;
}
