// Runs for /assets/*.mp4, /api/* and any address with no file behind it (see run_worker_first in wrangler.jsonc).
// /api/lead: the in-page surveys on /ppl and the homepage post here; we upsert the contact into GHL (Everpointe Media sub-account).
// Static assets ignore Range requests, and iPhone Safari won't play video without 206 responses.
import { dmVideo } from './dmvideo.js';
const GHL = 'https://services.leadconnectorhq.com';
const LOC = 'iR5Vtp0kMTBD8iOhv401';
// survey key -> GHL custom field id (existing "Agency Quiz" fields, so the values match the radio options)
// (folder "PPL Quiz"; 12-19: the trade question writes to Niche only, the Trade field is gone)
const FIELDS = {
  room_for_more_jobs: 'NbD3GuXUoJBCytgthn0T',
  where_jobs_come_from: 'D6Wurrlcuog6Rshw5W9s', monthly_revenue: 'WyoXadfpUCWVDLRLyck6',
  ppl_fit: 'sejkEKcP2g3HZCe26AYu', business_name: 'kxUO5gewnY0poedhDRXW',
  city_state: 'kAXlPvJaGS3AGk5ubMNO', niche: 'iQ6TGOSzjrQqAqAWTW8L',
};
const LABELS = {
  trade: 'Trade', other_trade: 'Other trade', room_for_more_jobs: 'Room for more jobs', where_jobs_come_from: 'Where jobs come from',
  monthly_revenue: 'Monthly revenue', ppl_fit: 'Pay-per-result fit',
  business_name: 'Business', city_state: 'City, State', niche: 'Niche',
};
// homepage "trade" answer -> GHL Niche option (GenBase and setters filter on Niche)
const TRADE_NICHE = {
  'Epoxy & floor coatings': 'Epoxy', 'Concrete & patios': 'Concrete', 'Artificial turf': 'Artificial Grass', 'Patio covers': 'Patio Covers', 'Something else': 'Other',
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

async function ghl(env, path, body) {
  const r = await fetch(GHL + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.GHL_TOKEN, Version: '2021-07-28', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + t.slice(0, 300));
  return t ? JSON.parse(t) : {};
}

async function lead(req, env) {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let d; try { d = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (d.website) return json({ ok: true }); // honeypot
  const clean = (v) => String(v ?? '').trim().slice(0, 200);
  const first = clean(d.first_name), last = clean(d.last_name), email = clean(d.email).toLowerCase();
  const phone = clean(d.phone).replace(/[^\d+]/g, '');
  if (!first || !/^\S+@\S+\.\S+$/.test(email) || phone.replace(/\D/g, '').length < 10) return json({ error: 'missing contact info' }, 400);
  const path = 'ppl'; // PPL-only since 12-16 (retainer offer retired)
  const page = d.page === 'call' ? 'call' : 'home'; // /call = the one landing page (ads, IG, organic); homepage = same quiz (12-19)
  if (!d.niche && TRADE_NICHE[d.trade]) d.niche = TRADE_NICHE[d.trade];
  const customFields = Object.entries(FIELDS).filter(([k]) => d[k]).map(([k, id]) => ({ id, field_value: clean(d[k]) }));
  const up = await ghl(env, '/contacts/upsert', {
    locationId: LOC, firstName: first, lastName: last, email, phone,
    companyName: clean(d.business_name), source: 'everpointemedia.com/' + (page === 'home' ? '' : page), customFields,
  });
  const id = up.contact?.id;
  if (!id) throw new Error('no contact id: ' + JSON.stringify(up).slice(0, 200));
  const lines = Object.keys(LABELS).filter((k) => d[k]).map((k) => `${LABELS[k]}: ${clean(d[k])}`);
  const video = /^[a-z0-9-]{2,61}$/.test(d.video || '') ? d.video : '';   // came from a personal video page
  const src = ['utm_source', 'utm_campaign', 'utm_content', 'fbclid'].filter((k) => d[k]).map((k) => `${k}=${clean(d[k])}`).join(' ');
  await ghl(env, `/contacts/${id}/notes`, { body:
    `/${page} survey → PPL (pay per result)\n${lines.join('\n')}` +
    `\nSMS consent: ${d.sms_consent ? 'yes' : 'no'} at ${new Date().toISOString()} from ${req.headers.get('CF-Connecting-IP') || '?'}` +
    (video ? `\nCame from outreach video: /${video}` : '') + (src ? `\nSource: ${src}` : '') });
  // tag last: "agency-survey" is the Survey Lead workflow trigger
  await ghl(env, `/contacts/${id}/tags`, { tags: [page + '-funnel', 'arm-' + page, 'path-' + path, ...(video ? ['dm-video'] : []), 'agency-survey'] });
  return json({ ok: true, path });
}

export default {
  async fetch(req, env) {
    if (new URL(req.url).pathname === '/api/lead') {
      try { return await lead(req, env); }
      catch (e) { console.error(e.stack || String(e)); return json({ error: 'server' }, 502); }
    }
    const dv = await dmVideo(req, env);   // /<slug> personal video pages, /dmv/*, /api/dmv
    if (dv) return dv;
    const asset = await env.ASSETS.fetch(new Request(req.url));
    if (asset.status !== 200) return asset;
    const buf = await asset.arrayBuffer();
    const size = buf.byteLength;
    const base = {
      'Content-Type': asset.headers.get('Content-Type') || 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=86400',
    };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('Range') || '');
    if (!m || (m[1] === '' && m[2] === '')) {
      return new Response(req.method === 'HEAD' ? null : buf, { headers: { ...base, 'Content-Length': String(size) } });
    }
    let start, end;
    if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
    }
    return new Response(req.method === 'HEAD' ? null : buf.slice(start, end + 1), {
      status: 206,
      headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
    });
  },
};
