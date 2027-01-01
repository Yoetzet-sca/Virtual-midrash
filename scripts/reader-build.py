#!/usr/bin/env python3
"""Turns the week's saved shul newsletters into a draft Shabbat Reader.

The AI step is only asked WHERE each article is: which printed lines it runs from and to. The words themselves
are then taken straight from the PDF, so nothing a writer wrote can be reworded. Each article is checked, and
one that fails a check is held back with the reason instead of being put in the draft.

  python3 scripts/reader-build.py <docs-store folder> [Shabbat date]
"""
import datetime, html, json, logging, os, re, sys, time, urllib.request
import pdfplumber
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from reader import layout
logging.disable(logging.CRITICAL)

STORE = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = os.environ.get('GEMINI_API_KEY', '')
weeks = sorted(d for d in os.listdir(os.path.join(STORE, 'reader')) if re.fullmatch(r'\d{4}-\d\d-\d\d', d))
WEEK = sys.argv[2] if len(sys.argv) > 2 else weeks[-1]
FOLDER = os.path.join(STORE, 'reader', WEEK)
manifest = json.load(open(os.path.join(FOLDER, 'manifest.json'), encoding='utf-8'))

ASK = """Below is every printed line of a synagogue's weekly Shabbat newsletter, one per row:
id | page | left-right edge | distance from top of page | type size | B if bold | the line's text

Columns run side by side, so a row never crosses a column. Find each ARTICLE of Torah learning in it: a devar Torah, a halakhah piece, questions and answers on the perasha, a perasha summary, a piece of Jewish history or biography, a note on the maqam of the week.
Leave out everything else: prayer and class schedules, sponsors and dedications, announcements, mazal tov and condolence notices, advertisements, page-number tables, contact details.

For each article give:
- "title": its title exactly as printed (a title on two lines joined with a space; a series name and a title joined as "Series: Title").
- "writer": the writer's name exactly as printed with any title such as Rabbi or Dr. Use "" if it is unsigned.
- "kind": one of "devar_torah", "halakhah", "questions", "summary", "history", "maqam", "other".
- "blocks": the body of the article as column runs in reading order. Each block is {"from": id of its first line, "to": id of its last line} within ONE column of ONE page, top to bottom. An article that continues in another column or on another page has one block for each part, in the order they are read.
  The body does NOT include the title, the writer's byline, notes like "continued on next page" or "continued from previous page", a closing line that is only the writer's name, photo captions, or a dedication box.
- "headings": ids of lines inside the body that are sub-headings (a short line on its own introducing a section). [] if none.
- "source_note": if the newsletter says the article comes from somewhere else (for example "Courtesy of TanachStudy.com", a website, a book, "adapted from ..." printed as a credit under the title), that credit exactly as printed; otherwise "".
- "outside": true if the article is reprinted from an outside website, book or organisation rather than written for this newsletter; otherwise false.

Answer with JSON only: {"pieces": [ ... ]}. Use only ids from the list. Do not write or correct any of the article text yourself.

THE LINES:
"""

def gemini(prompt):
    req = urllib.request.Request('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', headers={'x-goog-api-key': KEY})
    names = [m['name'].split('/')[-1] for m in json.load(urllib.request.urlopen(req, timeout=60)).get('models', [])]
    version = lambda n: float(re.search(r'gemini-(\d+(?:\.\d+)?)', n).group(1))
    flash = sorted([n for n in names if re.fullmatch(r'gemini-[\d.]+-flash', n)], key=version, reverse=True)
    last = 'no flash model is listed'
    for model in flash[:3]:
        body = {'contents': [{'role': 'user', 'parts': [{'text': prompt}]}], 'generationConfig': {'temperature': 0, 'responseMimeType': 'application/json'}}
        for attempt in range(3):
            try:
                req = urllib.request.Request(f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent', data=json.dumps(body).encode(), headers={'x-goog-api-key': KEY, 'content-type': 'application/json'})
                j = json.load(urllib.request.urlopen(req, timeout=300))
                text = ''.join(p.get('text', '') for p in j['candidates'][0]['content']['parts'] if not p.get('thought'))
                u = j.get('usageMetadata', {})
                print(f"  {model}: {u.get('promptTokenCount', 0)} tokens in, {u.get('candidatesTokenCount', 0)} out")
                return json.loads(text[text.index('{'):text.rindex('}') + 1])
            except urllib.error.HTTPError as e:
                last = f'{model}: {e.code} {e.read()[:300].decode("utf-8", "replace")}'
                if e.code not in (429, 500, 503): break
                time.sleep(20)
            except Exception as e:
                last = f'{model}: {type(e).__name__} {e}'
                time.sleep(5)
    raise RuntimeError(last)

plain = lambda h: re.sub(r'\s+', ' ', html.unescape(re.sub('<[^>]+>', ' ', h))).strip()
words = lambda s: re.findall(r"[a-z\u0590-\u05ff0-9]+", s.lower())
slug = lambda s: re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')

def build(src_id, entry):
    pdf = pdfplumber.open(os.path.join(STORE, entry['file']))
    scan = layout.scanned(pdf)
    segs = layout.listing(pdf, scan)
    rows = '\n'.join(f"{s['id']} | p{s['page']} | {s['x0']:.0f}-{s['x1']:.0f} | {s['top']:.0f} | {s['size']} | {'B' if s['bold'] else ''} | {s['text']}" for s in segs)
    answer = gemini(ASK + rows)
    by_id = {s['id']: s for s in segs}
    everything = set(words(' '.join(s['text'] for s in segs)))
    good, held, used = [], [], {}
    for n, a in enumerate(answer.get('pieces', [])):
        title, writer = str(a.get('title', '')).strip(), str(a.get('writer', '')).strip()
        why = []
        try:
            blocks = [{'from': int(b['from']), 'to': int(b['to'])} for b in a['blocks']]
            boxes = layout.boxes_for(blocks, segs)
            heads = [(by_id[int(h)]['page'], by_id[int(h)]['top'], by_id[int(h)]['x0'], by_id[int(h)]['x1']) for h in a.get('headings', []) if int(h) in by_id]
            body = layout.article(pdf, boxes, scan, heads)
        except Exception as e:
            held.append({'title': title, 'writer': writer, 'why': [f'its place in the newsletter could not be worked out ({type(e).__name__}: {e})']}); continue
        text = plain(body)
        ids = {i for b in blocks for i in range(b['from'], b['to'] + 1)}
        clash = sorted({used[i] for i in ids if i in used})
        if clash: why.append('it overlaps another article: ' + ', '.join(clash))
        if len(text) < (80 if a.get('kind') == 'maqam' else 300): why.append(f'only {len(text)} characters of text were found')
        missing = [w for w in words(title) if w not in everything]
        if not title or len(missing) > max(1, len(words(title)) // 4): why.append('its title is not printed in the newsletter as given')
        if writer and any(w not in everything for w in words(writer)): why.append('its writer is not printed in the newsletter as given')
        if not re.search(r'[.!?…:;”"’\'\)\]\u0590-\u05ff]$', text): why.append('it may be cut short: the last line does not end a sentence')
        if re.match(r'[a-z]', text): why.append('it may start in the middle of a sentence')
        if a.get('outside') and a.get('kind') not in ('summary', 'maqam'): why.append('it is reprinted from outside the shul' + (f" ({a.get('source_note')})" if a.get('source_note') else ''))
        piece = {'id': f"{src_id}-{slug(writer.split()[-1] if writer else title)[:24] or n}", 'title': title, 'writer': writer or entry['name'], 'kind': a.get('kind', 'other'), 'html': body}
        if a.get('source_note'): piece['note'] = str(a['source_note']).strip()
        if scan: piece['scanned'] = True
        if why: held.append({**piece, 'why': why})
        else:
            good.append(piece)
            for i in ids: used[i] = title
    seen = {}
    for p in good:  # two pieces by one writer need different ids
        seen[p['id']] = seen.get(p['id'], 0) + 1
        if seen[p['id']] > 1: p['id'] += f"-{seen[p['id']]}"
    return good, held, scan

sources = json.load(open(os.path.join(ROOT, 'content/reader/sources.json'), encoding='utf-8'))['sources']
draft = {'shabbat': WEEK, 'built': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'), 'sections': [], 'closing': [], 'held': [], 'waiting': []}
for s in sources:
    entry = manifest['sources'].get(s['id'], {})
    if entry.get('status') != 'saved':
        draft['waiting'].append({'name': s['name'], 'status': entry.get('status', 'no email yet')}); continue
    if not s.get('approved'):
        draft['waiting'].append({'name': s['name'], 'status': 'saved, but this shul has not agreed yet'}); continue
    print(f"{s['name']}:")
    try:
        good, held, scan = build(s['id'], entry)
    except Exception as e:
        print(f'  could not be split: {e}'); draft['waiting'].append({'name': s['name'], 'status': f'could not be split ({str(e)[:200]})'}); continue
    body = [p for p in good if p['kind'] not in ('summary', 'maqam')]
    if body: draft['sections'].append({'name': s['name'], 'pieces': body})
    draft['closing'] += [dict(p, source=s['name']) for p in good if p['kind'] in ('summary', 'maqam')]
    draft['held'] += [dict(h, source=s['name']) for h in held]
    for p in good: print(f"  ✓ {p['writer']}: {p['title']} ({len(plain(p['html']))} characters)")
    for h in held: print(f"  held: {h.get('writer', '')}: {h['title']} — {'; '.join(h['why'])}")
draft['sections'].sort(key=lambda x: x['name'])
json.dump(draft, open(os.path.join(FOLDER, 'draft.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f"Draft for {WEEK}: {sum(len(x['pieces']) for x in draft['sections'])} articles, {len(draft['closing'])} closing pieces, {len(draft['held'])} held, {len(draft['waiting'])} sources waiting.")
