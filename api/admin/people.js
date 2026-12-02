import { requireAuth } from '../../lib/admin-auth.js';
import { listPeople, getPerson, updatePerson, STAGES } from '../../lib/db.js';

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const email = typeof req.query?.email === 'string' ? req.query.email.trim().toLowerCase() : '';
      if (email) {
        const person = await getPerson(email);
        if (!person) return res.status(404).json({ error: 'Not found' });
        return res.status(200).json(person);
      }
      return res.status(200).json({ people: await listPeople(), stages: STAGES });
    }

    if (req.method === 'PATCH') {
      const b = req.body || {};
      const email = String(b.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Invalid email' });
      const patch = {};
      if (b.stage !== undefined) {
        if (!STAGES.includes(b.stage)) return res.status(400).json({ error: 'Invalid stage' });
        patch.stage = b.stage;
      }
      if (b.notes !== undefined) patch.notes = b.notes === null ? null : String(b.notes).slice(0, 10000);
      if (b.next_follow_up !== undefined) {
        if (b.next_follow_up !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.next_follow_up))) {
          return res.status(400).json({ error: 'next_follow_up must be YYYY-MM-DD or null' });
        }
        patch.next_follow_up = b.next_follow_up;
      }
      for (const k of ['name', 'phone', 'business']) {
        if (b[k] !== undefined) patch[k] = b[k] === null ? null : String(b[k]).trim().slice(0, 160) || null;
      }
      await updatePerson(email, patch);
      return res.status(200).json(await getPerson(email));
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('people failed:', err);
    return res.status(500).json({ error: 'Could not load people.' });
  }
}
