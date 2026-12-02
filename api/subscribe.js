import { addToWaitlist, INTENTS } from '../lib/db.js';

const INTENT_LABEL = {
  signup: 'Send me the details',
  preorder: 'Claim a founding spot',
  when_can_i_buy: 'Call me first',
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = req.body || {};
  // Honeypot: real users never see or fill this field.
  if (body.website) return res.status(200).json({ ok: true });

  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim().slice(0, 120) || null;
  const phone = String(body.phone || '').replace(/[^\d+() .-]/g, '').trim().slice(0, 32) || null;
  const business = String(body.business || '').trim().slice(0, 160) || null;
  const note = String(body.note || '').trim().slice(0, 2000) || null;
  const intent = INTENTS.includes(body.intent) ? body.intent : 'signup';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  let row;
  try {
    row = await addToWaitlist({ email, name, phone, business, intent, note, source: req.headers.referer || 'contractors' });
  } catch (err) {
    console.error('waitlist insert failed:', err);
    return res.status(500).json({ error: "Couldn't save that. Please try again or email raz@buildark.dev." });
  }

  // Emails are best-effort; the signup is already saved.
  const apiKey = process.env.RESEND_API_KEY;
  if (apiKey) {
    const first = name ? name.split(' ')[0] : null;
    const send = (payload) => fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(r => { if (!r.ok) r.text().then(t => console.error('Resend failed:', r.status, t)); })
      .catch(err => console.error('Resend error:', err));

    const tasks = [];
    if (row.inserted || row.upgraded) tasks.push(send({
        from: 'BuildArk Leads <raz@buildark.dev>',
        to: ['raz@buildark.dev'],
        subject: `[Contractors] ${INTENT_LABEL[intent]} — ${business || name || email}`,
        text: `New ${row.inserted ? 'lead' : 'update'} from buildark.dev/contractors\n\nIntent: ${INTENT_LABEL[intent]}\nName: ${name || '—'}\nBusiness: ${business || '—'}\nPhone: ${phone || '—'}\nEmail: ${email}\nNote: ${note || '—'}\n\n${intent === 'preorder' ? 'FOUNDING SPOT CLAIMED — text them today to confirm.' : intent === 'when_can_i_buy' ? 'They asked for a call first — call within one business day.' : ''}\n\nDashboard: https://buildark.dev/admin`,
      }));
    if (row.inserted || row.upgraded) {
      tasks.push(send({
        from: 'BuildArk <raz@buildark.dev>',
        to: [email],
        subject: intent === 'preorder' ? 'Got it — your founding spot request' : 'Got it — BuildArk contractor website',
        text: `${first ? `Hey ${first},` : 'Hey,'}\n\n${intent === 'preorder'
          ? `Your founding-spot request is in. Here's what happens next:\n\n1. I text or call you within one business day to confirm the spot and set a kickoff time.\n2. On the kickoff call (20 min) we go through your services, service area, photos, and reviews.\n3. Nothing is due until kickoff. Then it's $500 for the build and $99/month, locked for as long as you stay. First month free.\n4. Your site is live within 10 business days of kickoff.`
          : intent === 'when_can_i_buy'
          ? `You asked for a call before deciding. Smart. I'll call or text you within one business day. If you'd rather pick a time, grab one here: https://bookings.buildark.dev`
          : `Here are the details in one place:\n\n- 5-page contractor website: Home, Services, Gallery, Reviews, Contact\n- Quote-request form that goes straight to your phone and email\n- Click-to-call, Google Business link, mobile-first\n- Live within 10 business days of kickoff\n- Founding price for the first 4 contractors: $500 build + $99/month, first month free, locked for life\n- You own everything. Cancel the monthly any time and keep the site files.\n\nWhen you're ready, reply to this email or claim a spot at https://buildark.dev/contractors`}\n\nReply to this email any time. It comes straight to me.\n\nRaz\nBuildArk · Los Angeles, CA\nhttps://buildark.dev\n\nOne-time confirmation because you signed up at buildark.dev/contractors. No newsletter.`,
      }));
    }
    await Promise.all(tasks);
  }

  return res.status(200).json({ ok: true, intent, returning: !row.inserted });
}
