import { checkPassword, issueCookie, clearCookie } from '../../lib/admin-auth.js';

export default async function handler(req, res) {
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', clearCookie());
    return res.status(200).json({ ok: true });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  // Small fixed delay blunts brute-force attempts without a rate-limit store.
  await new Promise(r => setTimeout(r, 400));
  if (!checkPassword(req.body?.password)) {
    return res.status(401).json({ error: 'Wrong password.' });
  }
  res.setHeader('Set-Cookie', issueCookie());
  return res.status(200).json({ ok: true });
}
