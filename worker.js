// Runs only for /assets/*.mp4 (see run_worker_first in wrangler.jsonc).
// Static assets ignore Range requests, and iPhone Safari won't play video without 206 responses.
export default {
  async fetch(req, env) {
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
