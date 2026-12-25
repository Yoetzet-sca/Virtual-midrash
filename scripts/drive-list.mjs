// Lists a Google Drive folder shared by link (names only, nothing is downloaded) and tests whether one recording in
// it can be streamed. Used to look at a teacher's folder of classes before deciding how to bring them into the app.
//   node scripts/drive-list.mjs FOLDER_ID
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const files = []; const folders = [];
async function list(folder, path = '', depth = 0) {
  const html = await (await fetch(`https://drive.google.com/embeddedfolderview?id=${folder}#list`, { signal: AbortSignal.timeout(30000) })).text();
  const entries = [...html.matchAll(/<div class="flip-entry" id="entry-([\w-]+)"[\s\S]*?<a href="([^"]+)"[\s\S]*?<div class="flip-entry-title">([^<]*)<\/div>/g)];
  if (!entries.length) console.log(`! Nothing listed in ${path || 'the folder'} (${html.length} characters returned)`);
  for (const [, id, href, title] of entries) {
    const name = decode(title).trim();
    if (/\/folders\//.test(href)) { folders.push(path + name); if (depth < 5) await list(id, `${path}${name}/`, depth + 1); continue; }
    files.push({ id, name: path + name });
  }
}
await list(process.argv[2]);
const ext = {}; for (const f of files) { const e = (f.name.match(/\.([A-Za-z0-9]{2,4})$/) || [, '(none)'])[1].toLowerCase(); ext[e] = (ext[e] || 0) + 1; }
console.log(`Listed ${files.length} files in ${folders.length} folders. By type: ${JSON.stringify(ext)}`);
console.log(`Folders:\n  ${folders.slice(0, 80).join('\n  ')}`);
console.log(`Sample files:\n  ${[...files.slice(0, 25), ...files.slice(-10)].map((f) => f.name).join('\n  ')}`);
const audio = files.find((f) => /\.(mp3|m4a|wav|aac|ogg)$/i.test(f.name)) || files[0];
if (audio) for (const url of [`https://drive.usercontent.google.com/download?id=${audio.id}&export=download&confirm=t`, `https://drive.google.com/uc?export=download&id=${audio.id}`]) {
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-65535' }, signal: AbortSignal.timeout(30000) });
    console.log(`Stream test (${audio.name}) ${new URL(url).host}: ${res.status} type=${res.headers.get('content-type')} range=${res.headers.get('content-range')} accept-ranges=${res.headers.get('accept-ranges')} length=${res.headers.get('content-length')} cors=${res.headers.get('access-control-allow-origin')}`);
  } catch (e) { console.log(`Stream test failed: ${e.message}`); }
}
