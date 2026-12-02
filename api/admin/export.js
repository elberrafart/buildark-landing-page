import { requireAuth } from '../../lib/admin-auth.js';
import { getAllRows } from '../../lib/db.js';

const esc = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  try {
    const rows = await getAllRows();
    const header = 'id,email,name,phone,business,intent,note,source,created_at,updated_at';
    const lines = rows.map(r => [r.id, r.email, r.name, r.phone, r.business, r.intent, r.note, r.source, r.created_at?.toISOString?.() ?? r.created_at, r.updated_at?.toISOString?.() ?? r.updated_at].map(esc).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="buildark-early-access-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send([header, ...lines].join('\n'));
  } catch (err) {
    console.error('export failed:', err);
    return res.status(500).json({ error: 'Could not export.' });
  }
}
