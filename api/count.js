import { ensureSchema, sql } from '../lib/db.js';

// Public, cached count for the "N people on the list" line. No personal data.
export default async function handler(req, res) {
  try {
    await ensureSchema();
    const [{ total }] = await sql()`select count(*)::int as total from waitlist`;
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    return res.status(200).json({ total });
  } catch (err) {
    console.error('count failed:', err);
    return res.status(200).json({ total: 0 });
  }
}
