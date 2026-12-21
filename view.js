import{esc,now,T,info,table}from'./lib.js';
const pills=h=>Object.values(h||{}).map((s,i)=>`<span class=pill>S${i+1}: ${s[0]}-${s[1]}</span>`).join(''),
 hs=u=>/^https:\/\//.test(u||'')?esc(u):'';
export const TABS=[['r','res'],['t','tbl'],['f','nxt']];
// Set won / match won: big panel, kept on screen for at least 6 seconds even if the scorer moves on at once
export function track(st,m,repaint){if(!m||!m.A)return;const n=(m.h||[]).length+1;let k;
 if(m.st==='SW'){const w=m.A.p>m.B.p?m.A:m.B;k=`<div class="card won"><h1>${T('swon',n)}</h1><div class=wn>${esc(w.n)}</div><div class=fs>${m.A.p}–${m.B.p}</div></div>`}
 else if(m.st==='MW'){const w=m.A.s>m.B.s?m.A:m.B;k=`<div class="card won"><h1>🏆 ${T('mwon')}</h1><div class=wn>${esc(w.n)}</div><div class=fs>${m.A.s}–${m.B.s}</div></div>`}
 if(k){st.cel={t:Date.now()+6500,h:k};setTimeout(repaint,6600)}}
export function hero(D,st){const m=D.live,c=st.cel&&Date.now()<st.cel.t?st.cel.h:'';
 if(!m||!m.A||m.st==='I')return c||`<div class=card><span class=badge>${T('idle')}</span></div>`;
 const i=info(m),n=(m.h||[]).length+1,tl=m.to&&m.to.e>now()?Math.ceil((m.to.e-now())/1000):0,
 tm=(x,k)=>`<div class=team style="--c:${esc(x.c)}"><div>${esc(x.n)}${m.sv===k?' 🏐':''}</div><div class=score>${x.p}</div><small>${T('sets')} ${x.s} · ${'●'.repeat(x.t)}${'○'.repeat(Math.max(0,m.R.to-x.t))}</small></div>`;
 return`${c}<div class=card><div class=row><span class="badge live">${m.st==='P'?T('paused'):T('live')}</span><small>${esc(m.l||'')} ${T('set')} ${Math.min(n,m.R.ns)}/${m.R.ns}</small></div><div class=vs>${tm(m.A,'A')}${tm(m.B,'B')}</div><div class=row>${i.mp?`<b class=alert>${T('mp')}</b>`:i.sp?`<b class=alert>${T('sp')}</b>`:''}${i.dc?`<b class=alert>${T('deuce')}</b>`:''}${i.sw?`<b class=alert>${T('cs')}</b>`:''}${tl?`<b>⏱ ${tl}s</b>`:''}</div><div class=pills>${pills(m.h)}</div></div>`}
// organizer content: break banner (while paused or between sets), message, prizes, ticker
export function promo(D){const p=D.promo||{},m=D.live,br=m&&(m.st==='P'||m.st==='SW'),L=s=>(s||'').split('\n').filter(Boolean).map(esc);let h='';
 if(br&&(p.bh||p.bb||p.bi))h+=`<div class="card ban">${hs(p.bi)?`<img src="${hs(p.bi)}" alt="" onerror="this.remove()">`:''}<b>${esc(p.bh||'')}</b><div>${esc(p.bb||'')}</div></div>`;
 if(p.mt||p.mb)h+=`<div class=card><b>${esc(p.mt||'')}</b><div>${esc(p.mb||'')}</div>${hs(p.mu)?`<a class="btn p" target=_blank rel=noopener href="${hs(p.mu)}">${esc(p.ml||'Open')}</a>`:''}</div>`;
 if(p.pz)h+=`<div class=card>${L(p.pz).map(x=>`<div>🏆 ${x}</div>`).join('')}</div>`;
 if(p.tk)h+=`<div class=tick><span>${L(p.tk).join(' • ')}</span></div>`;return h}
export function body(D,tab){const nm=i=>D.teams&&D.teams[i]?esc(D.teams[i].n):'?';
 if(tab==='r')return Object.values(D.res||{}).sort((a,b)=>b.ts-a.ts).map(r=>`<div class=card><div class=row><b>${nm(r.a)} vs ${nm(r.b)}</b><b>${r.sa} - ${r.sb}</b></div><div class=pills>${pills(r.h)}</div></div>`).join('')||`<p class=mut>${T('none')}</p>`;
 if(tab==='t')return`<div class=card><div class=scroll><table><tr><th>#<th>${T('teams')}<th>P<th>W<th>L<th>${T('sets')}<th>Pts</tr>${table(D.teams,D.res).map((x,i)=>`<tr><td>${i+1}<td>${esc(x.n)}<td>${x.P}<td>${x.W}<td>${x.L}<td>${x.SW}-${x.SL}<td><b>${x.Pts}</b></tr>`).join('')}</table></div></div>`;
 return Object.values(D.fix||{}).filter(f=>f.s!=='done').sort((a,b)=>a.o-b.o).map(f=>`<div class=card><div class=row><b>${nm(f.a)} vs ${nm(f.b)}</b>${f.s==='live'?`<span class="badge live">${T('live')}</span>`:''}</div><small>${esc(f.l||'')}</small></div>`).join('')||`<p class=mut>${T('none')}</p>`}
// mounts the whole public view into a document or a Shadow DOM root; returns the repaint function
export function mount(R,id,onmeta){const $=s=>R.querySelector(s);let D={},tab='r',md='',st={cel:null},ph='';
 const paint=()=>{if(!D.meta){$('#hero').innerHTML=`<div class=card>${T(md?'none':'conn')}</div>`;return}onmeta&&onmeta(D.meta);
  $('#tb').innerHTML=TABS.map(([k,l])=>`<button class="btn ${tab===k?'on':''}" data-t=${k}>${T(l)}</button>`).join('');$('#hero').innerHTML=hero(D,st);
  const p=promo(D);if(p!==ph){ph=p;$('#pr').innerHTML=p}$('#bd').innerHTML=body(D,tab);$('#dl').textContent=md==='poll'?T('delay'):''};
 $('#tb').onclick=e=>{const b=e.target.closest('[data-t]');if(b){tab=b.dataset.t;paint()}};
 import('./watch.js').then(w=>w.watch(id,d=>{D=d;track(st,D.live,paint);paint()},m=>{md=m;paint()}));
 setInterval(()=>{if(D.live&&D.live.to)$('#hero').innerHTML=hero(D,st)},1000);paint();return paint}
// styles for the Blogspot widget (inside Shadow DOM, so no theme can touch it)
export const CSS=`:host{display:block}*{box-sizing:border-box}.w{font:16px/1.4 'Plus Jakarta Sans','Noto Sans Devanagari',system-ui,sans-serif;color:#0f172a;background:#f4f6fb;padding:12px;border-radius:24px;max-width:100%}
.card{background:#fff;border-radius:20px;padding:14px;margin:0 0 10px;display:grid;gap:8px;box-shadow:0 1px 3px #0002}.row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.badge{font-size:14px;font-weight:700;padding:4px 10px;border-radius:99px;background:#e2e8f0}.badge.live{background:#dc2626;color:#fff}
.vs{display:grid;grid-template-columns:1fr 1fr;gap:10px}.team{text-align:center;border-top:6px solid var(--c);padding-top:8px;font-weight:800;min-width:0;overflow-wrap:anywhere}.score{font-size:clamp(56px,16vw,96px);font-weight:800;line-height:1}
small,.mut{color:#475569;font-size:14px}.pills{display:flex;gap:6px;flex-wrap:wrap}.pill{font-size:14px;background:#e2e8f0;border-radius:99px;padding:3px 10px}.alert{color:#b45309;font-weight:800}
.won{text-align:center;background:#1d4ed8;color:#fff;border-radius:28px}.won h1{font-size:clamp(36px,9vw,56px);margin:0}.wn{font-size:clamp(24px,6vw,38px);font-weight:800}.fs{font-size:clamp(72px,20vw,128px);font-weight:800;line-height:1}
.tabs{display:flex;gap:6px;margin-bottom:8px;overflow-x:auto}.btn{font:inherit;font-weight:700;min-height:48px;padding:0 16px;border-radius:99px;border:0;background:#e2e8f0;color:#0f172a;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}.btn.on,.btn.p{background:#1d4ed8;color:#fff}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%}td,th{padding:8px 6px;text-align:left;border-bottom:1px solid #e2e8f0}
.ban img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:14px}.tick{overflow:hidden;white-space:nowrap;font-weight:700;margin-bottom:10px}.tick span{display:inline-block;padding-left:100%;animation:tk 28s linear infinite}@keyframes tk{to{transform:translateX(-100%)}}
@media(prefers-reduced-motion:reduce){.tick{white-space:normal}.tick span{padding:0;animation:none}}`;
