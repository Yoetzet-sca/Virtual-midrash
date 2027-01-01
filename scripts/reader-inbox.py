#!/usr/bin/env python3
"""Reads the Shabbat Reader inbox and keeps this week's shul newsletters.

For each source in content/reader/sources.json it finds the newest matching email of the last six days,
follows the newsletter link in it and, if that is a PDF, saves it under reader/<Shabbat date>/ in the
folder given as the first argument, with a manifest saying what was found. It reads mail only: nothing
is sent, marked or deleted. Nothing from the emails is printed except the source's name and the subject.
"""
import datetime, email, email.header, email.utils, hashlib, html, imaplib, json, os, re, sys, urllib.request

OUT = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCES = json.load(open(os.path.join(ROOT, 'content/reader/sources.json'), encoding='utf-8'))['sources']
USER, PASSWORD = os.environ.get('READER_GMAIL_ADDRESS', '').strip(), os.environ.get('READER_GMAIL_APP_PASSWORD', '').replace(' ', '')
if not USER or not PASSWORD:
    sys.exit('The two secrets READER_GMAIL_ADDRESS and READER_GMAIL_APP_PASSWORD are not both set.')

now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-5)))
shabbat = (now + datetime.timedelta(days=(5 - now.weekday()) % 7)).date()  # this coming Saturday, or today if it is Saturday
since = (now - datetime.timedelta(days=6)).strftime('%d-%b-%Y')

def text_of(value):
    return ''.join(p.decode(enc or 'utf-8', 'replace') if isinstance(p, bytes) else p for p, enc in email.header.decode_header(value or ''))

def html_of(msg):
    for part in msg.walk():
        if part.get_content_type() == 'text/html':
            return part.get_payload(decode=True).decode(part.get_content_charset() or 'utf-8', 'replace')
    return ''

def links(page):
    for m in re.finditer(r'<a\b[^>]*\bhref="([^"]+)"[^>]*>(.*?)</a>', page, re.S | re.I):
        yield html.unescape(m.group(1)), re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', m.group(2)))).strip()

def fetch_pdf(url):
    if not url.startswith('https://'):
        return None, 'not an https link'
    req = urllib.request.Request(url, headers={'User-Agent': 'KolSCA-Reader/1.0 (+https://kolsca.com)'})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read(25_000_001)
        final = r.geturl()
    if len(data) > 25_000_000:
        return None, 'larger than 25 MB'
    if not data.startswith(b'%PDF-'):
        return None, 'the link is not a PDF'
    return (data, final.split('?')[0]), None

box = imaplib.IMAP4_SSL('imap.gmail.com')
try:
    box.login(USER, PASSWORD)
except imaplib.IMAP4.error:
    sys.exit('Gmail did not accept the sign-in. Check the app password, and that 2-Step Verification is on.')
box.select('"[Gmail]/All Mail"', readonly=True)
_, found = box.search(None, 'SINCE', since)
ids = found[0].split()
print(f'Signed in. {len(ids)} emails since {since}.')

newest = {}
for i in ids:
    _, data = box.fetch(i, '(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])')
    head = email.message_from_bytes(data[0][1])
    who, subject = text_of(head.get('From')), text_of(head.get('Subject'))
    name = email.utils.parseaddr(who)[0] or who
    try: when = email.utils.parsedate_to_datetime(head.get('Date'))
    except Exception: continue
    for s in SOURCES:
        if s['from'].lower() in name.lower() and re.search(s['subject'], subject, re.I):
            if s['id'] not in newest or when > newest[s['id']][0]:
                newest[s['id']] = (when, i, subject)

folder = os.path.join(OUT, 'reader', shabbat.isoformat())
os.makedirs(folder, exist_ok=True)
manifest_path = os.path.join(folder, 'manifest.json')
manifest = json.load(open(manifest_path, encoding='utf-8')) if os.path.exists(manifest_path) else {'shabbat': shabbat.isoformat(), 'sources': {}}
for s in SOURCES:
    entry = {'name': s['name'], 'approved': bool(s.get('approved'))}
    if s['id'] not in newest:
        entry['status'] = 'no email yet'
    else:
        when, i, subject = newest[s['id']]
        entry.update(subject=subject, received=when.astimezone(datetime.timezone.utc).isoformat(timespec='seconds'))
        if s.get('inline'):
            entry['status'] = 'in the email itself'
        else:
            _, data = box.fetch(i, '(BODY.PEEK[])')
            page = html_of(email.message_from_bytes(data[0][1]))
            want = [u for u, t in links(page) if (s.get('link') and s['link'].lower() in t.lower()) or (s.get('href') and re.search(s['href'], u, re.I))]
            if not want:
                entry['status'] = 'no newsletter link found in the email'
            elif s.get('fetch') is False:
                entry.update(status='link found; read by hand', why=s.get('why', ''))
            else:
                try:
                    got, problem = fetch_pdf(want[0])
                except Exception as e:
                    got, problem = None, f'could not open the link ({type(e).__name__})'
                if not got:
                    entry['status'] = problem
                else:
                    data, final = got
                    open(os.path.join(folder, s['id'] + '.pdf'), 'wb').write(data)
                    entry.update(status='saved', file=f"reader/{shabbat.isoformat()}/{s['id']}.pdf", url=final, sha1=hashlib.sha1(data).hexdigest(), bytes=len(data))
    manifest['sources'][s['id']] = entry
    print(f"{s['name']}: {entry['status']}" + (f" ({entry.get('subject', '')})" if 'subject' in entry else ''))
box.logout()
json.dump(manifest, open(manifest_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
