import { requireAuth } from '../../lib/admin-auth.js';
import { getStats, getTraffic, getCrmSummary } from '../../lib/db.js';

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  try {
    res.setHeader('Cache-Control', 'no-store');
    const [leads, traffic, crm] = await Promise.all([getStats(), getTraffic(), getCrmSummary()]);
    return res.status(200).json({ ...leads, traffic, crm });
  } catch (err) {
    console.error('stats failed:', err);
    return res.status(500).json({ error: 'Could not load stats.' });
  }
}
