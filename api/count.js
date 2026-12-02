import { getPublicCounts } from '../lib/db.js';

// Public, cached count for the "N people on the list" line. No personal data.
export default async function handler(req, res) {
  try {
    const { total, preorders } = await getPublicCounts();
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    return res.status(200).json({ total, preorders, founding_spots: 4, founding_left: Math.max(0, 4 - preorders) });
  } catch (err) {
    console.error('count failed:', err);
    return res.status(200).json({ total: 0, preorders: 0, founding_spots: 4, founding_left: 4 });
  }
}
