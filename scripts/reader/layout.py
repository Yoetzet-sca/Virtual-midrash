"""Finds the printed lines of a newsletter page, split at column gutters, and turns a run of lines into an article's text."""
import re, statistics
from . import ex

def scanned(pdf):
    """A scanned newsletter: its text layer was added by a reading program, so it has spaces of its own but no bold or italic."""
    fonts = {c['fontname'] for p in pdf.pages[:2] for c in p.chars[:400]}
    return any('glyphless' in f.lower() for f in fonts)

def segments(page, pno):
    """Every printed line on the page, cut where a column gutter runs through it."""
    chars = [c for c in page.chars if c['text'].strip() and c['size'] <= 28 and 0 <= c['x0'] <= page.width and 0 <= c['top'] <= page.height]
    rows = []
    for c in sorted(chars, key=lambda c: (c['top'] + c['bottom']) / 2):
        mid = (c['top'] + c['bottom']) / 2
        if rows and abs(rows[-1]['mid'] - mid) <= 3: rows[-1]['chars'].append(c)
        else: rows.append({'mid': mid, 'chars': [c]})
    out = []
    for r in rows:
        cs = sorted(r['chars'], key=lambda c: c['x0'])
        size = statistics.median(c['size'] for c in cs)
        top, bottom = min(c['top'] for c in cs), max(c['bottom'] for c in cs)
        cuts = []
        for a, b in zip(cs, cs[1:]):
            g0, g1 = a['x1'], b['x0']
            if g1 - g0 < 3: continue
            # a gutter: white from a few lines above to a few lines below, with text on both sides of it on other lines too
            lo, hi = top - 4.2 * size, bottom + 4.2 * size
            near = [c for c in chars if lo <= (c['top'] + c['bottom']) / 2 <= hi]
            # the widest strip of the gap that no other line prints in
            busy = sorted((max(g0, c['x0']), min(g1, c['x1'])) for c in near if c['x1'] > g0 and c['x0'] < g1 and abs((c['top'] + c['bottom']) / 2 - r['mid']) > 3)
            free, at = [], g0
            for u, v in busy:
                if u > at: free.append((at, u))
                at = max(at, v)
            if at < g1: free.append((at, g1))
            if not free: continue
            x0, x1 = max(free, key=lambda f: f[1] - f[0])
            if x1 - x0 < 3: continue
            other = [c for c in near if abs((c['top'] + c['bottom']) / 2 - r['mid']) > 3]
            left = {round((c['top'] + c['bottom']) / 2 / 4) for c in other if g0 - 70 <= c['x1'] <= x0 + 0.5}
            right = {round((c['top'] + c['bottom']) / 2 / 4) for c in other if x1 - 0.5 <= c['x0'] <= g1 + 70}
            if left and right and len(left) + len(right) >= 3: cuts.append((x0 + x1) / 2)
        parts, start = [], 0
        for cut in cuts + [1e9]:
            part = [c for c in cs[start:] if c['x0'] < cut]
            start += len(part)
            if part: parts.append(part)
        for part in parts:
            out.append({'page': pno, 'x0': min(c['x0'] for c in part), 'x1': max(c['x1'] for c in part), 'top': min(c['top'] for c in part), 'bottom': max(c['bottom'] for c in part),
                        'size': round(statistics.median(c['size'] for c in part), 1), 'bold': sum('bold' in c['fontname'].lower() or 'demi' in c['fontname'].lower() for c in part) > len(part) / 2})
    return out

def listing(pdf, is_scan):
    """The lines of the whole newsletter, numbered, with where each one is printed."""
    ex.GAP = 9 if is_scan else 0.2
    segs = []
    for pno, page in enumerate(pdf.pages, 1):
        found = segments(page, pno)
        # reading order within a page: by column (lines that share their left part), then downward
        cols = []
        for s in sorted(found, key=lambda s: s['x0']):
            for col in cols:
                if s['x0'] < col['x1'] - 20 and s['x1'] > col['x0'] + 20 and abs(s['x0'] - col['x0']) < 130: col['x1'] = max(col['x1'], s['x1']); col['segs'].append(s); break
            else: cols.append({'x0': s['x0'], 'x1': s['x1'], 'segs': [s]})
        for col in cols:
            for s in sorted(col['segs'], key=lambda s: s['top']):
                got = ex.lines(page, (max(0, s['x0'] - 1), max(0, s['top'] - 1), min(page.width, s['x1'] + 1), min(page.height, s['bottom'] + 1)))
                s['text'] = ' '.join(ex.text(l) for l in got).strip()
                if s['text']: s['id'] = len(segs) + 1; segs.append(s)
    return segs

def boxes_for(blocks, segs):
    """Each block (first line to last line of one column) as the area of the page it covers."""
    by_id = {s['id']: s for s in segs}
    out = []
    for b in blocks:
        a, z = by_id[int(b['from'])], by_id[int(b['to'])]
        if a['page'] != z['page'] or z['top'] < a['top']: raise ValueError(f"block {b} does not run down one page")
        x0, x1, top, bottom = min(a['x0'], z['x0']), max(a['x1'], z['x1']), a['top'], z['bottom']
        grew = True
        while grew:  # widen to the whole column: every line between the two that overlaps what we have
            grew = False
            for s in segs:
                if s['page'] == a['page'] and top - 1 <= s['top'] and s['bottom'] <= bottom + 1 and s['x0'] < x1 - 15 and s['x1'] > x0 + 15 and (s['x0'] < x0 - 0.5 or s['x1'] > x1 + 0.5):
                    x0, x1, grew = min(x0, s['x0']), max(x1, s['x1']), True
        out.append((a['page'], x0 - 2, top - 1.5, x1 + 2, bottom + 1.5))
    return out

def article(pdf, boxes, is_scan, headings=()):
    """The article printed in these areas, as paragraphs. The words are the PDF's own; nothing is rewritten."""
    ex.GAP = 9 if is_scan else 0.2
    ls = []
    for bi, (p, x0, t, x1, b) in enumerate(boxes):
        page = pdf.pages[p - 1]
        got = ex.lines(page, (max(0, x0), max(0, t), min(page.width, x1), min(page.height, b)))
        caps = [l for l in got if l['size'] > 28]
        got = [l for l in got if l['size'] <= 28]
        for c in caps:  # a drop capital belongs in front of the line beside it
            beside = [l for l in got if l['x0'] > c['x0'] + 5 and l['top'] > c['top'] - 4]
            if beside: min(beside, key=lambda l: l['top'])['pre'] = ex.text(c)
        if not got: continue
        right = max(l['x1'] for l in got)
        for l in got: l.update(box=bi, right=right, head=any(hp == p and abs(ht - l['top']) < 3 and hx < l['x1'] and l['x0'] < hx1 for hp, ht, hx, hx1 in headings))
        ls += got
    tops = [b['top'] - a['top'] for a, b in zip(ls, ls[1:]) if a['box'] == b['box'] and 4 < b['top'] - a['top'] < 40]
    pitch = statistics.median(tops) if tops else 12
    limit = pitch * 1.28
    paras, cur, prev = [], None, None
    for l in ls:
        m = l.get('pre', '') + ex.marked(l)
        plain = re.sub('<[^>]+>', '', m)
        he = bool(re.search('[\u0590-\u05FF]', plain)) and not re.search('[A-Za-z]', plain)
        new = True
        if prev is not None:
            if l['box'] == prev['box']: new = (l['top'] - prev['top']) > limit
            else: new = prev['x1'] < prev['right'] - 12
            if he != prev['he']: new = True
            if he and prev['he'] and (l['top'] - prev['top']) < limit + 4: new = False
        if l['head'] or (prev is not None and prev['head']): new = True
        if new or cur is None: cur = {'he': he, 'head': l['head'], 'parts': [m]}; paras.append(cur)
        else:
            last = cur['parts'][-1]; lp = re.sub('<[^>]+>', '', last)
            if re.search(r'[A-Za-z]-$', lp) and re.match(r'(<[^>]+>)*[a-z]', m):
                cur['parts'][-1] = re.sub(r'-((</[^>]+>)*)$', r'\1', last); cur['parts'].append('\x00' + m)
            else: cur['parts'].append(m)
        l['he'] = he; prev = l
    out = []
    for p in paras:
        t = ' '.join(p['parts']).replace(' \x00', '')
        t = re.sub(r'</(b|i)>(\s*)<\1>', r'\2', t); t = re.sub(r'\s+', ' ', t).strip()
        t = re.sub(r'<(b|i)>(\s*)</\1>', r'\2', t)
        t = re.sub(r' </(i|b)>(?=[\w(“"])', r'</\1> ', t); t = re.sub(r' </(i|b)>', r'</\1>', t)
        if is_scan: t = re.sub(r'(\w) l\b', r'\1l', t)  # the reading program splits a final "l" off some words
        if t and p['head']: out.append('<h4>' + re.sub(r'</?b>', '', t) + '</h4>')
        elif t: out.append(f'<p class="he" dir="rtl">{t}</p>' if p['he'] else f'<p>{t}</p>')
    return ''.join(out)
