import { useEffect, useRef, useState } from 'react';
import type { AppData } from '../types';

// Give Lively's own donation form (their simpler design: no suggested amounts, no "in honor of", no address), shown inside the page. Payment is handled entirely by Give Lively.
function GiveLivelyForm({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const slug = url.split('/donate/')[1]?.split(/[?#/]/)[0] || '';
  useEffect(() => {
    if (!slug) return;
    const s = document.createElement('script');
    s.src = `https://secure.givelively.org/widgets/simple_donation/${slug}.js?show_suggested_amount_buttons=false&show_in_honor_of=false&address_required=false&has_required_custom_question=false`;
    document.head.appendChild(s);
    return () => { s.remove(); };
  }, [slug]);
  return (
    <div className="gl-wrap">
      <div ref={box} id="give-lively-widget" className="gl-simple-donation-widget" />
      <p className="gl-help">Form not showing? <a href={url} target="_blank" rel="noreferrer">Open the donation page</a></p>
    </div>
  );
}

const DAYS: Record<string, string> = { Sun: 'Sundays', Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays' };

// `place` is what follows #/give/ in the address: "pledge" opens the Pledge tab.
// (There is no "sponsor a class": the classes are the teachers' own, gathered here from where they post them, and are
// not paid for by the SCA, so sponsoring one is not ours to offer.)
export function Give({ data, place = '' }: { data: AppData; place?: string }) {
  const [kind, setKind] = useState<'donate' | 'pledge'>(place.split('/')[0] === 'pledge' ? 'pledge' : 'donate');
  const [amount, setAmount] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const mail = (subject: string, lines: string[]) => `mailto:${data.links.officeEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.filter(Boolean).join('\n'))}`;
  const contact = [`Name: ${name.trim()}`, `Phone: ${phone.trim()}`, `Email: ${email.trim()}`];
  const pledgeMail = mail('Pledge to the SCA', ['I’d like to make a pledge to the SCA.', '', `Amount: $${amount.trim()}`, '', ...contact, '', 'Please contact me to arrange payment.']);
  const hasContact = name.trim() && phone.trim() && /^\S+@\S+\.\S+$/.test(email.trim());
  // The address follows the tab, so a link copied from here (or Back) leads to the tab that was showing.
  const pick = (k: typeof kind) => { setKind(k); history.replaceState(null, '', '#/give' + (k === 'donate' ? '' : '/' + k)); };

  return (
    <div className="page">
      <img className="give-logo" src="./brand/sca-primary-white.png" alt="Sephardic Community Alliance" />
      <div><h1 className="big">Keep the Torah flowing</h1><p className="muted">Your gift supports the SCA and keeps Kol SCA free for the whole community.</p></div>
      <div className="seg">
        <button className={kind === 'donate' ? 'on' : ''} aria-pressed={kind === 'donate'} onClick={() => pick('donate')}>Donate</button>
        <button className={kind === 'pledge' ? 'on' : ''} aria-pressed={kind === 'pledge'} onClick={() => pick('pledge')}>Pledge</button>
      </div>

      {kind === 'donate' && <><GiveLivelyForm url={data.links.giveLively} /><p className="muted small center">Card, Apple Pay or Google Pay · Tax receipt by email</p></>}

      {kind === 'pledge' && <>
        <p className="muted">Make a pledge now and pay later. The SCA office will contact you to arrange payment.</p>
        <div className="field"><label htmlFor="g-amount">Pledge amount</label>
          <div className="money"><span>$</span><input id="g-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0" /></div>
        </div>
        <div className="field"><label htmlFor="g-name">Your name</label><input id="g-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="g-phone">Phone</label><input id="g-phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        <div className="field"><label htmlFor="g-email">Email</label><input id="g-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <a className={'btn wide' + (hasContact && amount.trim() ? '' : ' off')} aria-disabled={!(hasContact && amount.trim())} href={hasContact && amount.trim() ? pledgeMail : undefined}>Prepare pledge email</a>
        <p className="muted small center">{hasContact ? 'Opens an email to the SCA office with these details filled in. Press send to finish.' : 'Add your name, phone and email so the office can reach you.'}</p>
      </>}
      <p className="muted small center"><a href="#/privacy">Privacy &amp; terms</a></p>
    </div>
  );
}
