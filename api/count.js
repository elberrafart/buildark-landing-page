import { getPublicCounts } from '../lib/db.js';

// Founding spots per offer page. /contractors and /coaches each count their own.
const FOUNDING = { contractors: 4, coaches: 3 };

// Public, cached count for the "N founding spots open" line. No personal data.
export default async function handler(req, res) {
  const segment = FOUNDING[req.query?.segment] ? req.query.segment : 'contractors';
  const spots = FOUNDING[segment];
  try {
    const { total, preorders } = await getPublicCounts(segment);
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    return res.status(200).json({ segment, total, preorders, founding_spots: spots, founding_left: Math.max(0, spots - preorders) });
  } catch (err) {
    console.error('count failed:', err);
    return res.status(200).json({ segment, total: 0, preorders: 0, founding_spots: spots, founding_left: spots });
  }
}
