// Personal outreach video pages (12-24): everpointemedia.com/<slug> = the homepage behind a full-screen personal video.
// Videos live in the R2 bucket "everpointe-videos" (binding VIDEOS), uploaded by tools/prospecting/dm_videos.py. Never in git.
//   v/<slug>.json {owner, business, secs}   v/<slug>.mp4   v/<slug>.jpg   seen/<slug>/<play|half|done> (first time it happened)
const SLUG = /^\/([a-z0-9][a-z0-9-]{1,60})\/?$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function dmVideo(req, env) {
  const url = new URL(req.url);
  const file = /^\/dmv\/([a-z0-9-]+)\.(mp4|jpg)$/.exec(url.pathname);
  if (file) return media(req, env, `v/${file[1]}.${file[2]}`, file[2] === 'mp4' ? 'video/mp4' : 'image/jpeg');
  if (url.pathname === '/api/dmv') return seen(req, env);
  const m = SLUG.exec(url.pathname);
  if (!m || !['GET', 'HEAD'].includes(req.method)) return null;
  const meta = await env.VIDEOS.get(`v/${m[1]}.json`);
  if (!meta) return null;
  const v = await meta.json(), slug = m[1];
  const home = await env.ASSETS.fetch(new Request(new URL('/', url)));
  const title = v.owner ? `${v.owner}, I made you a quick video` : 'I made you a quick video';
  const r = new HTMLRewriter()
    .on('title', { element(e) { e.setInnerContent(title); } })
    .on('meta[property="og:title"]', { element(e) { e.setAttribute('content', title); } })
    .on('meta[property="og:description"]', { element(e) { e.setAttribute('content', `For ${v.business}, from Michael at Everpointe Media`); } })
    .on('meta[property="og:url"]', { element(e) { e.setAttribute('content', `${url.origin}/${slug}`); } })
    .on('head', { element(e) {
      e.append(`<meta name="robots" content="noindex,nofollow"><meta property="og:image" content="${url.origin}/dmv/${slug}.jpg">${CSS}`, { html: true });
    } })
    .on('span.callout', { element(e) { e.setInnerContent('Contractors:'); } })
    .on('body', { element(e) { e.prepend(overlay(slug, v), { html: true }); } })
    .transform(new Response(home.body, home));
  const h = new Headers(r.headers);
  h.set('Cache-Control', 'no-store'); h.set('X-Robots-Tag', 'noindex, nofollow'); h.delete('ETag');
  return new Response(r.body, { status: 200, headers: h });
}

async function media(req, env, key, type) {
  const head = await env.VIDEOS.head(key);
  if (!head) return new Response('Not found', { status: 404 });
  const size = head.size, base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=3600' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('Range') || '');
  let start = 0, end = size - 1, status = 200;
  if (m && (m[1] || m[2])) {   // iPhone Safari needs real 206 answers
    if (m[1] === '') start = Math.max(0, size - Number(m[2]));
    else { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), size - 1); }
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
    status = 206; base['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  base['Content-Length'] = String(end - start + 1);
  if (req.method === 'HEAD') return new Response(null, { status, headers: base });
  const o = await env.VIDEOS.get(key, { range: { offset: start, length: end - start + 1 } });
  return new Response(o.body, { status, headers: base });
}

async function seen(req, env) {
  const no = (s) => new Response(null, { status: s });
  if (req.method !== 'POST') return no(405);
  let d; try { d = await req.json(); } catch { return no(400); }
  if (!/^[a-z0-9-]{2,61}$/.test(d.slug || '') || !['play', 'half', 'done'].includes(d.ev)) return no(400);
  if (!(await env.VIDEOS.head(`v/${d.slug}.json`))) return no(404);
  const key = `seen/${d.slug}/${d.ev}`;
  if (!(await env.VIDEOS.head(key))) await env.VIDEOS.put(key, new Date().toISOString());
  return no(204);
}

const CSS = `<style>
#dmv{position:fixed;inset:0;z-index:99999;background:#0b0a08;display:none;align-items:center;justify-content:center;flex-direction:column;transition:opacity .9s ease;padding:max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom))}
.dmv-on #dmv{display:flex}.dmv-on,.dmv-on body{overflow:hidden!important}
#dmv.bye{opacity:0;pointer-events:none}
#dmv h2{font-size:clamp(22px,4vw,34px);text-align:center;margin:0 0 18px;color:#fffdf8}
#dmv .box{position:relative;max-width:min(1000px,100%);line-height:0}
#dmv video{display:block;max-width:100%;max-height:72vh;max-height:72dvh;border-radius:14px;background:#000}
#dmv button{position:absolute;inset:0;width:100%;border:0;background:rgba(11,10,8,.28);cursor:pointer;border-radius:14px;display:flex;align-items:center;justify-content:center}
#dmv.playing button{background:transparent}#dmv.playing button span{display:none}
#dmv button span{font:800 19px/1 Archivo,Inter,sans-serif;color:#1a1204;background:#dfa93f;padding:20px 30px;border-radius:999px;box-shadow:0 8px 40px rgba(0,0,0,.5)}
#dmv button:focus-visible{outline:3px solid #ecc673;outline-offset:3px}
#dmv .bar{width:min(1000px,100%);height:6px;background:#322c21;border-radius:9px;margin-top:16px;overflow:hidden}#dmv .bar i{display:block;height:100%;width:0;background:#dfa93f;transition:width .3s linear}
#dmv p{margin:12px 0 0;color:#aea799;font-size:15px;text-align:center}
@media(prefers-reduced-motion:reduce){#dmv{transition:none}}
</style>`;

function overlay(slug, v) {
  const t = v.secs ? `${Math.floor(v.secs / 60)}:${String(Math.round(v.secs % 60)).padStart(2, '0')}` : '';
  return `<div id="dmv" role="dialog" aria-modal="true" aria-label="Personal video"><h2>${v.owner ? 'Hey ' + esc(v.owner) + ', I' : 'I'} made this for you</h2>
<div class="box"><video id="dmvV" src="/dmv/${slug}.mp4" poster="/dmv/${slug}.jpg" preload="auto" playsinline disablepictureinpicture disableremoteplayback></video><button id="dmvB" type="button" aria-label="Play or pause video"><span>▶ Play video</span></button></div>
<div class="bar"><i id="dmvI"></i></div><p id="dmvT">${t ? t + ' · ' : ''}Michael, Everpointe Media</p></div>
<script>(function(){
var KEY='dmv_${slug}',R=document.documentElement,o=document.getElementById('dmv'),v=document.getElementById('dmvV'),b=document.getElementById('dmvB'),bar=document.getElementById('dmvI'),t=document.getElementById('dmvT'),far=0,sent={};
try{if(localStorage.getItem(KEY)&&!/[?&]again/.test(location.search))return;}catch(e){}
R.classList.add('dmv-on');b.focus({preventScroll:true});
function ev(n){if(sent[n])return;sent[n]=1;try{fetch('/api/dmv',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:'${slug}',ev:n})});}catch(e){}if(window.fbq)fbq('trackCustom','OutreachVideo',{step:n});}
function out(){o.classList.add('bye');window.scrollTo(0,0);setTimeout(function(){R.classList.remove('dmv-on');o.remove();},950);}
b.onclick=function(){if(v.paused){var p=v.play();if(p)p.catch(function(){});}else v.pause();};
v.onplay=function(){o.classList.add('playing');ev('play');};
v.onpause=function(){if(!v.ended)o.classList.remove('playing');};
v.ontimeupdate=function(){if(v.seeking)return;far=Math.max(far,v.currentTime);var d=v.duration||0;if(!d)return;bar.style.width=((1-Math.pow(1-Math.min(1,v.currentTime/d),2.4))*100)+'%';t.textContent='Michael, Everpointe Media';/* fast at first, slows down, full exactly at the end; no countdown, it would not match the bar */if(v.currentTime>d/2)ev('half');};
v.onseeking=function(){if(v.currentTime>far+1)v.currentTime=far;};
v.onratechange=function(){if(v.playbackRate!==1)v.playbackRate=1;};
v.oncontextmenu=b.oncontextmenu=function(e){e.preventDefault();};
v.onended=function(){ev('done');try{localStorage.setItem(KEY,'1');}catch(e){}out();};
v.onerror=out; /* a broken video must never trap someone */
})();</script>`;
}
