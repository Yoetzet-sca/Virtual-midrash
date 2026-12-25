import { useEffect, useRef, useState } from 'react';
import type { AppData } from '../types';

// Give Lively's own donation form (their simpler design: no suggested amounts, no "in honor of", no address), shown inside the page. Payment is handled entirely by Give Lively.
function GiveLivelyForm({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  // The organization and, when there is one, its campaign: "sephardic-community-alliance/kol-sca".
  const slug = (url.split('/donate/')[1] || '').split(/[?#]/)[0].replace(/\/+$/, '');
  // Once the form has drawn itself, the "Form not showing?" line has done its job and steps aside.
  const [drawn, setDrawn] = useState(false);
  // The form takes a second or two to arrive. Until it has had a fair chance, say it is loading; only after that offer
  // the way round ("Form not showing?"), which used to flash up on every visit.
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLate(true), 7000); return () => clearTimeout(t); }, []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    // "Drawn" is judged by what a person would see: the form's box has grown, or something has been put in it. (The
    // form arrives in a way that looking for its fields alone did not catch, so "Loading…" stayed up under a form that
    // was already there.) Looked at when the page changes, and on a timer as well for the first half minute.
    const wrap = el.parentElement || el;
    const seen = () => { if (el.offsetHeight > 90 || el.childElementCount > 0 || !!el.shadowRoot || wrap.querySelector('iframe, form, input, button')) { setDrawn(true); return true; } return false; };
    const o = new MutationObserver(seen); o.observe(wrap, { childList: true, subtree: true, attributes: true });
    let n = 0; const t = setInterval(() => { if (seen() || ++n > 75) clearInterval(t); }, 400);
    seen();
    return () => { o.disconnect(); clearInterval(t); };
  }, []);
  useEffect(() => {
    if (!slug) return;
    const s = document.createElement('script');
    s.src = `https://secure.givelively.org/widgets/simple_donation/${slug}.js?show_suggested_amount_buttons=false&show_in_honor_of=true&address_required=false&has_required_custom_question=false`; // as in the embed code Give Lively gives the SCA for this campaign
    document.head.appendChild(s);
    return () => { s.remove(); };
  }, [slug]);
  return (
    <div className="gl-wrap">
      <div ref={box} id="give-lively-widget" className="gl-simple-donation-widget" />
      {!drawn && !late && <p className="gl-help quiet" role="status"><span className="spin small" aria-hidden="true" /> Loading the donation form…</p>}
      {!drawn && late && <p className="gl-help">Form not showing? <a href={url} target="_blank" rel="noreferrer">Open the donation page</a></p>}
    </div>
  );
}

const GIVE_LOGO_H = 243; // the logo file is 900 by 365: saying so up front keeps the page from jumping when it loads
const DAYS: Record<string, string> = { Sun: 'Sundays', Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays' };

// `place` is what follows #/give/ in the address: "pledge" opens the Pledge tab.
// (There is no "sponsor a class": the classes are the teachers' own, gathered here from where they post them, and are
// not paid for by the SCA, so sponsoring one is not ours to offer.)
export function Give({ data, place = '' }: { data: AppData; place?: string }) {
  const [kind, setKind] = useState<'donate' | 'pledge'>(place.split('/')[0] === 'pledge' ? 'pledge' : 'donate');
  const [seenDonate, setSeenDonate] = useState(kind === 'donate');
  useEffect(() => { if (kind === 'donate') setSeenDonate(true); }, [kind]);
  const [amount, setAmount] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const mail = (subject: string, lines: string[]) => `mailto:${data.links.officeEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.filter(Boolean).join('\n'))}`;
  const contact = [`Name: ${name.trim()}`, `Phone: ${phone.trim()}`, `Email: ${email.trim()}`];
  // The office reads this cold: the subject and first line say where it came from and what it is.
  const pledgeMail = mail('Kol SCA pledge' + (amount.trim() ? ` — $${amount.trim()}` : ''), ['This pledge was made on Kol SCA (kolsca.com), the SCA’s Torah classes app, from its Give page.', '', 'I’d like to make a pledge to the Sephardic Community Alliance.', '', `Amount: $${amount.trim()}`, '', ...contact, '', 'Please contact me to arrange payment.', '', 'Sent from the Pledge form on Kol SCA.']);
  const hasContact = name.trim() && phone.trim() && /^\S+@\S+\.\S+$/.test(email.trim());
  // The address follows the tab, so a link copied from here (or Back) leads to the tab that was showing.
  // The donation form is someone else's code and, as it draws itself, can pull the page down to it, so the heading
  // above was on screen for Pledge and gone for Donate. For a moment after opening or switching, the page is held at
  // the top unless the person scrolls, taps or types.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let el: HTMLElement | null = top.current;
    while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    const sc = el || document.scrollingElement as HTMLElement | null;
    if (!sc) return;
    sc.scrollTop = 0;
    let held = true;
    const keep = () => { if (held && sc.scrollTop !== 0) sc.scrollTop = 0; };
    const free = () => { held = false; };
    sc.addEventListener('scroll', keep);
    const acts = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    acts.forEach((a) => addEventListener(a, free, { passive: true, capture: true }));
    const t = setTimeout(free, 3000);
    return () => { clearTimeout(t); sc.removeEventListener('scroll', keep); acts.forEach((a) => removeEventListener(a, free, { capture: true })); };
  }, [kind]);
  const pick = (k: typeof kind) => { setKind(k); history.replaceState(null, '', '#/give' + (k === 'donate' ? '' : '/' + k)); };

  return (
    <div className="page give" ref={top}>
      <img className="give-logo" src="./brand/sca-primary-white.png" alt="Sephardic Community Alliance" width={600} height={GIVE_LOGO_H} />
      <div><h1 className="big">Keep the Torah flowing</h1><p className="muted">Your gift supports the SCA and keeps Kol SCA free for the whole community.</p></div>
      <div className="seg">
        <button className={kind === 'donate' ? 'on' : ''} aria-pressed={kind === 'donate'} onClick={() => pick('donate')}>Donate</button>
        <button className={kind === 'pledge' ? 'on' : ''} aria-pressed={kind === 'pledge'} onClick={() => pick('pledge')}>Pledge</button>
      </div>

      {/* The donation form stays on the page while Pledge is showing (only hidden), so coming back to Donate does not
          load it again from nothing. It is first put there when Donate is first opened. */}
      {seenDonate && <div hidden={kind !== 'donate'} className="give-donate"><GiveLivelyForm url={data.links.giveLively} /><p className="muted small center">Card, Apple Pay or Google Pay · Tax receipt by email</p></div>}

      {kind === 'pledge' && <>
        <div className="field"><label htmlFor="g-amount">Pledge amount</label>
          <div className="money"><span>$</span><input id="g-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" /></div>
        </div>
        <div className="field tight"><label htmlFor="g-name">Your name</label><input id="g-name" placeholder="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field tight"><label htmlFor="g-phone">Phone</label><input id="g-phone" placeholder="Phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        <div className="field tight"><label htmlFor="g-email">Email</label><input id="g-email" placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <a className={'btn wide' + (hasContact && amount.trim() ? '' : ' off')} aria-disabled={!(hasContact && amount.trim())} href={hasContact && amount.trim() ? pledgeMail : undefined}>Prepare pledge email</a>
        <p className="muted small center">{hasContact ? 'Opens an email to the SCA office with these details. Press send, and the office will contact you to arrange payment.' : 'Pledge now and pay later. Add your name, phone and email so the SCA office can reach you.'}</p>
      </>}
      <p className="muted small center only-phone"><a href="#/privacy">Privacy &amp; terms</a></p>
    </div>
  );
}
