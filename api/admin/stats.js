import { requireAuth } from '../../lib/admin-auth.js';
import { getStats } from '../../lib/db.js';

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  try {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(await getStats());
  } catch (err) {
    console.error('stats failed:', err);
    return res.status(500).json({ error: 'Could not load stats.' });
  }
}
