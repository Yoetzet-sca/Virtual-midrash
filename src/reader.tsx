// Reading a written piece (a PDF) without leaving Kol SCA. The piece opens over whatever screen you were on, a class
// that is playing keeps playing, and the phone's back button closes it. The pages are drawn here from the PDF itself,
// so they look exactly as printed. The same reader is for any PDF the app links to (the newsletters will use it too).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { IX, IShare } from './icons';

export type Reading = { title: string; by?: string; file: string; url?: string };
let reading: Reading | null = null;
const subs = new Set<() => void>();
const set = (d: Reading | null) => { reading = d; subs.forEach((f) => f()); };
// Opening adds a step to the browser's history, so "back" closes the reader and does not leave the screen under it.
export function openDoc(d: Reading) { if (reading) return; history.pushState({ kolReader: 1 }, ''); set(d); }
const shut = () => { if (history.state?.kolReader) history.back(); else set(null); };
if (typeof window !== 'undefined') {
  addEventListener('popstate', () => { if (reading) set(null); });
  addEventListener('hashchange', () => { if (reading) set(null); });
}

type Pdf = { numPages: number; getPage: (n: number) => Promise<Page>; destroy: () => void };
type Page = { getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: object) => { promise: Promise<void>; cancel: () => void }; getTextContent: () => Promise<{ items: { str?: string; hasEOL?: boolean }[] }> };
// The PDF reader is a large piece of code, fetched only when someone first opens a written piece.
let lib: Promise<{ getDocument: (o: object) => { promise: Promise<Pdf> } }> | null = null;
const load = () => lib || (lib = Promise.all([import('pdfjs-dist/legacy/build/pdf'), import('pdfjs-dist/legacy/build/pdf.worker.min.js?url')]).then(([m, w]) => {
  const pdf = ((m as { default?: unknown }).default || m) as { GlobalWorkerOptions: { workerSrc: string }; getDocument: (o: object) => { promise: Promise<Pdf> } };
  pdf.GlobalWorkerOptions.workerSrc = (w as { default: string }).default;
  return pdf;
}).catch((e) => { lib = null; throw e; }));

const ZOOMS = [1, 1.5, 2.2];

function PageView({ pdf, n, zoom, shape }: { pdf: Pdf; n: number; zoom: number; shape: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(n <= 2);
  const [ratio, setRatio] = useState(shape);
  const [text, setText] = useState('');
  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '900px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let live = true; let job: { promise: Promise<void>; cancel: () => void } | null = null;
    pdf.getPage(n).then((page) => {
      const el = box.current, cv = canvas.current;
      if (!live || !el || !cv) return;
      const one = page.getViewport({ scale: 1 });
      setRatio(one.height / one.width);
      // Sharp on a phone's dense screen, but never so large that an old phone runs out of memory for the picture.
      const want = el.clientWidth * Math.min(window.devicePixelRatio || 1, 2.5);
      const scale = Math.min(want / one.width, Math.sqrt(12_000_000 / (one.width * one.height)));
      const v = page.getViewport({ scale });
      cv.width = Math.floor(v.width); cv.height = Math.floor(v.height);
      job = page.render({ canvasContext: cv.getContext('2d'), viewport: v });
      job.promise.catch(() => { /* cancelled by a zoom or by closing */ });
      // The words themselves, for screen readers: the page is otherwise only a picture.
      page.getTextContent().then((t) => live && setText(t.items.map((i) => (i.str || '') + (i.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim())).catch(() => {});
    }).catch(() => {});
    return () => { live = false; job?.cancel(); };
  }, [pdf, n, near, zoom]);
  return (
    <div ref={box} className="reader-page" style={{ aspectRatio: `1 / ${ratio}` }}>
      <canvas ref={canvas} role="img" aria-label={`Page ${n}`} />
      {text && <div className="sr-only reader-text">{text}</div>}
    </div>
  );
}

export function DocReader() {
  const d = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => reading, () => null);
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [shape, setShape] = useState(1.294); // a US Letter page, until the real one is known
  const [state, setState] = useState<'wait' | 'ready' | 'failed'>('wait');
  const [zoom, setZoom] = useState(0);
  const [n, setN] = useState(0);
  const [copied, setCopied] = useState(false);
  const [menu, setMenu] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setPdf(null); setState('wait'); setZoom(0); setMenu(false);
    if (!d) return;
    let live = true; let got: Pdf | null = null;
    const slow = setTimeout(() => live && setState((s) => (s === 'wait' ? 'failed' : s)), 25000);
    load().then((p) => p.getDocument({ url: d.file }).promise).then(async (doc) => {
      got = doc;
      if (!live) { doc.destroy(); return; }
      try { const v = (await doc.getPage(1)).getViewport({ scale: 1 }); if (live) setShape(v.height / v.width); } catch { /* the default shape will do */ }
      if (live) { setPdf(doc); setState('ready'); }
    }).catch(() => live && setState('failed'));
    const k = (e: KeyboardEvent) => e.key === 'Escape' && shut();
    addEventListener('keydown', k);
    close.current?.focus();
    const was = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { live = false; clearTimeout(slow); removeEventListener('keydown', k); document.body.style.overflow = was; got?.destroy(); };
  }, [d, n]);
  if (!d) return null;
  const full = new URL(d.file, location.href).href;
  // Phones have their own share sheet. A computer's browser usually has none, so there a small menu offers the same
  // two ways the class Share sheet does: WhatsApp, or copy the link.
  const text = [d.title, d.by].filter(Boolean).join(' — ');
  const share = async () => {
    if (typeof navigator.share === 'function') { try { await navigator.share({ title: d.title, text, url: full }); } catch { /* closed without sharing */ } return; }
    setMenu((m) => !m);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(full); setCopied(true); setTimeout(() => { setCopied(false); setMenu(false); }, 1200); } catch { setCopied(false); } };
  return (
    <div className="reader-back" onClick={shut}>
      <div className="reader" role="dialog" aria-modal="true" aria-label={d.title} onClick={(e) => e.stopPropagation()}>
        <header className="reader-head">
          <button ref={close} className="reader-btn" onClick={shut} aria-label="Close and go back"><IX size={22} /></button>
          <span className="reader-title"><b>{d.title}</b>{d.by && <small>{d.by}{pdf ? ` · ${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'}` : ''}</small>}</span>
          {state === 'ready' && <button className="reader-btn text" onClick={() => setZoom((z) => (z + 1) % ZOOMS.length)} aria-label={zoom === ZOOMS.length - 1 ? 'Back to normal size' : 'Make the page larger'}>{zoom === ZOOMS.length - 1 ? 'A−' : 'A+'}</button>}
          <span className="reader-share">
            <button className="reader-btn" onClick={share} aria-label="Share this piece" aria-expanded={menu}><IShare size={20} /></button>
            {menu && <span className="reader-menu" role="menu">
              <a role="menuitem" className="btn wide wa" href={'https://wa.me/?text=' + encodeURIComponent(`${text}\n${full}`)} target="_blank" rel="noreferrer" onClick={() => setTimeout(() => setMenu(false), 300)}>Send on WhatsApp</a>
              <button role="menuitem" className="btn wide ghost" onClick={copy}>{copied ? 'Link copied ✓' : 'Copy link'}</button>
            </span>}
          </span>
        </header>
        <div className="reader-pages">
          {state === 'wait' && <div className="reader-note" role="status"><span className="spin" aria-hidden="true" /><p>Opening “{d.title}”…</p></div>}
          {state === 'failed' && (
            <div className="reader-note" role="alert">
              <h2>This piece did not open.</h2>
              <p className="muted">Check your connection and try again.</p>
              <button className="btn" onClick={() => setN((x) => x + 1)}>Try again</button>
              <a className="textlink" href={d.url || d.file} target="_blank" rel="noreferrer">Open the PDF in your browser instead</a>
            </div>
          )}
          {pdf && <div className="reader-sheet" style={{ width: `${ZOOMS[zoom] * 100}%` }}>
            {Array.from({ length: pdf.numPages }, (_, i) => <PageView key={i} pdf={pdf} n={i + 1} zoom={zoom} shape={shape} />)}
            <p className="reader-end muted small"><a href={d.file} download={`${d.title}.pdf`}>Save the PDF</a></p>
          </div>}
        </div>
      </div>
    </div>
  );
}
