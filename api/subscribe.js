import { addToWaitlist, INTENTS } from '../lib/db.js';

const INTENT_LABEL = {
  signup: 'Keep me posted',
  preorder: 'Reserve a build slot',
  when_can_i_buy: 'When can I start?',
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = req.body || {};
  // Honeypot: real users never see or fill this field.
  if (body.website) return res.status(200).json({ ok: true });

  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim().slice(0, 120) || null;
  const note = String(body.note || '').trim().slice(0, 2000) || null;
  const intent = INTENTS.includes(body.intent) ? body.intent : 'signup';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  let row;
  try {
    row = await addToWaitlist({ email, name, intent, note, source: req.headers.referer || 'early-access' });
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

    const tasks = [
      send({
        from: 'BuildArk Early Access <raz@buildark.dev>',
        to: ['raz@buildark.dev'],
        subject: `[Early access] ${INTENT_LABEL[intent]} — ${email}`,
        text: `New early-access ${row.inserted ? 'signup' : 'update'}\n\nEmail: ${email}\nName: ${name || '—'}\nIntent: ${INTENT_LABEL[intent]}\nNote: ${note || '—'}\n\nDashboard: https://buildark.dev/admin`,
      }),
    ];
    if (row.inserted) {
      tasks.push(send({
        from: 'BuildArk <raz@buildark.dev>',
        to: [email],
        subject: "You're on the BuildArk early-access list",
        text: `${first ? `Hey ${first},` : 'Hey,'}\n\nYou're on the list. When the next build slots open you'll hear from me first, before anyone else.\n\n${intent === 'preorder' ? "You asked to reserve a slot. I'll reach out personally to lock in your place and early-access pricing.\n\n" : ''}${intent === 'when_can_i_buy' ? "You asked when you can start. I'll reply with real availability within one business day.\n\n" : ''}Reply to this email any time if you want to talk sooner.\n\nRaz\nBuildArk · Los Angeles, CA\nhttps://buildark.dev\n\nYou're receiving this one-time confirmation because you signed up at buildark.dev/early-access. No newsletter, no drip campaign.`,
      }));
    }
    await Promise.all(tasks);
  }

  return res.status(200).json({ ok: true, intent, returning: !row.inserted });
}
