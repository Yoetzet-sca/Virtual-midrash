// Written pieces (PDFs), kept with the site. They used to open from the old site's storage in a new browser tab, which
// took people out of Kol SCA and would have broken the day the old site is switched off. This keeps a copy of each one
// in a folder given on the command line (the workflow keeps that folder on the `docs-store` branch, so the main branch
// stays small), copies them into the published site, and tells the app where each one is. A piece that cannot be
// fetched keeps its old link, and the app falls back to opening that.
import { readFile, writeFile, mkdir, copyFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('..', import.meta.url);
const store = process.argv[2] ? new URL(process.argv[2].replace(/\/?$/, '/'), `file://${process.cwd()}/`) : new URL('docs-store/', root);
const pub = new URL('public/docs/', root);
const file = new URL('public/data/app.json', root);
const data = JSON.parse(await readFile(file, 'utf8'));
await mkdir(store, { recursive: true });
await mkdir(pub, { recursive: true });
const MAX = 20 * 1024 * 1024; // nothing written is anywhere near this; a far larger file is a mistake, not a devar Torah
const keyOf = (url) => createHash('sha1').update(url).digest('hex').slice(0, 12);
const todo = (data.docs || []).filter((d) => /^https:\/\//.test(d.url || '') && !existsSync(new URL(`${keyOf(d.url)}.pdf`, store)));
let made = 0, failed = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let d; (d = todo.pop());) {
    try {
      const res = await fetch(d.url, { signal: AbortSignal.timeout(45000) });
      if (!res.ok) throw new Error(String(res.status));
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > MAX) throw new Error(`too large (${Math.round(bytes.length / 1048576)} MB)`);
      if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('not a PDF');
      await writeFile(new URL(`${keyOf(d.url)}.pdf`, store), bytes);
      made++;
    } catch (e) { failed++; console.log(`  ! ${d.title}: ${String(e.message).split('\n')[0]}`); }
  }
}));
let here = 0, size = 0;
for (const d of data.docs || []) {
  const name = `${keyOf(d.url || '')}.pdf`;
  if (!existsSync(new URL(name, store))) continue;
  await copyFile(new URL(name, store), new URL(name, pub));
  d.file = `./docs/${name}`; here++;
}
for (const f of await readdir(pub)) size += (await stat(new URL(f, pub))).size;
await writeFile(file, JSON.stringify(data));
console.log(`✓ Written pieces: ${here} of ${(data.docs || []).length} kept with the site (${made} fetched now${failed ? `, ${failed} could not be fetched and keep their old link` : ''}); ${Math.round(size / 1048576)} MB.`);
