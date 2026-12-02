import { createHash } from 'node:crypto';
import { recordPageView } from '../lib/db.js';

// Page-view beacon. No cookies, no raw IPs stored: the visitor id is a hash of
// ip + user agent + day, so it can't be joined across days or to a person.
const ALLOWED_ORIGINS = ['https://buildark.dev', 'https://www.buildark.dev', 'https://bookings.buildark.dev'];
const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|monitor|preview|facebookexternalhit|curl\/|wget\//i;

function cors(req, res) {
  const origin = req.headers.origin || '';
  if (ALLOWED_ORIGINS.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export default async function handler(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).end();

  const ua = req.headers['user-agent'] || '';
  if (!ua || BOT_RE.test(ua)) return res.status(204).end();

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') return res.status(204).end();

  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '') || null;
  const path = str(body.path, 200);
  if (!path || !path.startsWith('/') || path.startsWith('/admin') || path.startsWith('/api')) return res.status(204).end();

  const referrer = str(body.ref, 500);
  let ref_host = null;
  if (referrer) {
    try { ref_host = new URL(referrer).hostname.replace(/^www\./, ''); } catch { /* ignore */ }
  }
  const host = str(body.host, 100);
  if (ref_host && host && ref_host === host.replace(/^www\./, '')) ref_host = null; // internal navigation

  const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '').split(',')[0].trim();
  const day = new Date().toISOString().slice(0, 10);
  const salt = process.env.ADMIN_SECRET || 'buildark';
  const visitor = createHash('sha256').update(`${salt}|${day}|${ip}|${ua}`).digest('base64url').slice(0, 24);

  const view = {
    host,
    path,
    referrer,
    ref_host,
    utm_source: str(body.utm_source, 80),
    utm_medium: str(body.utm_medium, 80),
    utm_campaign: str(body.utm_campaign, 120),
    country: str(req.headers['x-vercel-ip-country'], 8),
    region: str(req.headers['x-vercel-ip-country-region'], 40),
    city: str(req.headers['x-vercel-ip-city'] ? decodeURIComponent(req.headers['x-vercel-ip-city']) : '', 80),
    device: /mobi|android|iphone|ipad/i.test(ua) ? 'mobile' : 'desktop',
    visitor,
  };

  try {
    await recordPageView(view);
  } catch (err) {
    console.error('track failed:', err);
  }
  return res.status(204).end();
}
