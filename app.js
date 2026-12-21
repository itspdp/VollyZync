
import{fb,esc,now,T,langBtn,footer,need,tgt,won,info,rederive,table,toast,sheet,ask}from'./lib.js';
let F,u,pf,ad,S=[],V=[],AK='p',flip=0;
const $=s=>document.querySelector(s),A=$('#app'),R=p=>F.ref(F.db,p),RT=()=>F.ref(F.db),cp=o=>JSON.parse(JSON.stringify(o)),sh=h=>A.innerHTML=h;
const clr=a=>a.splice(0).forEach(f=>f()),on=(a,p,fn)=>a.push(F.onValue(R(p),s=>fn(s.val())));
const err=e=>toast('⚠ '+(/permission/i.test(e.message)?T('denied'):e.message));
const PAL=['#1d4ed8','#dc2626','#059669','#d97706','#7c3aed','#0891b2','#be185d','#4d7c0f'];
const inapp=/FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(navigator.userAgent);
const base=location.href.replace(/[#?].*$/,'').replace(/[^/]*$/,'');
const ac={};A.onclick=e=>{const b=e.target.closest('[data-a]');if(b&&!b.disabled&&ac[b.dataset.a])ac[b.dataset.a](b.dataset,b)};

// ---------- sign in / register / waiting ----------
const vIn=()=>sh(`<div class=card><h2>${T('welcome')}</h2>${inapp?`<p class=warn>${T('inapp')}</p>`:''}<button class="btn p big" data-a=in>${T('signin')}</button></div>`);
const vReg=()=>sh(`<div class=card><h2>${T('reg')}</h2><label>${T('role')}<select id=rl><option value=organizer>${T('org')}<option value=scorer>${T('sco')}</select></label><label>${T('name')}<input id=nm maxlength=40 value="${esc(u.displayName||'')}"></label><button class="btn p big" data-a=reg>${T('send')}</button></div>`);
Object.assign(ac,{in:()=>F.signInWithPopup(F.auth,new F.GoogleAuthProvider()).catch(err),
 reg(){const n=$('#nm').value.trim();if(!n)return;F.set(R('users/'+u.uid),{name:n,role:$('#rl').value,status:$('#rl').value==='scorer'?'approved':'pending',em:u.email,ts:now()}).catch(err)},
 async me(){const x=await sheet(`<form method=dialog><p><b>${esc(pf?pf.name:T('adm'))}</b><br><small>${T(ad?'adm':pf&&pf.role==='organizer'?'org':'sco')}</small></p><div class=row><button class=btn value=0>${T('cancel')}</button><button class="btn p" value=1>${T('out')}</button></div></form>`);if(x.v==='1')F.signOut(F.auth)}});
$('#me').dataset.a='me';$('#me').onclick=()=>ac.me();$('#lg').append(langBtn(()=>go()));

// ---------- router ----------
function go(){if(!F||u===undefined)return;clr(V);A.onchange=null;$('#me').hidden=!u;const h=location.hash.split('/');
 if(!u)return vIn();
 if(ad===undefined||pf===undefined)return sh('<div class=card>…</div>');
 if(!ad&&!pf){vReg();if(h[1]==='join')$('#rl').value='scorer';return}
 if(!ad&&pf.status!=='approved')return sh(`<div class=card>${T(pf.status==='pending'?'wait':'susp')}</div>`);
 $('#me').textContent=(pf?pf.name:T('adm')).slice(0,1).toUpperCase();
 if(h[1]==='join'&&h[2]&&!ad)return vJoin(h[2]);if(h[1]==='t'&&h[2])return vMan(h[2]);if(h[1]==='s'&&h[2])return vScore(h[2]);
 ad?vAdmin():vHome(pf.role)}
addEventListener('hashchange',go);

// ---------- home (organizer and scorer) ----------
function vHome(r){sh(`<div class=row><h2>${T('mine')}</h2>${r==='organizer'?`<button class="btn p" data-a=nt>＋ ${T('newt')}</button>`:''}</div><div id=ls></div>`);
 const M={},pl=()=>{$('#ls').innerHTML=Object.entries(M).filter(([,x])=>x&&x.name).map(([id,x])=>`<div class=card><b>${esc(x.name)}</b><small>${esc(x.venue||'')}</small><div class=row>${r==='organizer'?`<a class="btn sm" href="#/t/${id}">${T('manage')}</a>`:''}<a class="btn sm p" href="#/s/${id}">${T('score')}</a><a class="btn sm" target=_blank rel=noopener href="#/v/${id}">${T('pub')}</a></div></div>`).join('')||`<div class=card>${T(r==='organizer'?'noT':'noS')}</div>`};
 on(V,'mine/'+u.uid,m=>{Object.keys(m||{}).forEach(id=>{if(!(id in M)){M[id]=0;on(V,'pub/'+id+'/meta',x=>{M[id]=x;pl()})}});pl()})}
ac.nt=async()=>{const x=await sheet(`<form method=dialog><h3>${T('newt')}</h3><label>${T('tname')}<input id=n required maxlength=60></label><label>${T('venue')}<input id=v maxlength=60></label><label>${T('blog')}<input id=b type=url placeholder=https://></label><div class=row><button class=btn value=0 formnovalidate>${T('cancel')}</button><button class="btn p" value=1>${T('save')}</button></div></form>`);
 if(x.v!=='1')return;const id=F.push(R('pub')).key;
 try{await F.set(R('pub/'+id+'/meta'),{owner:u.uid,name:x.q('#n').value.trim(),venue:x.q('#v').value.trim(),blog:x.q('#b').value.trim(),r:{ns:3,pts:25,dec:15,w2:1,cap:0,to:2}});await F.set(R('mine/'+u.uid+'/'+id),true);location.hash='#/t/'+id}catch(e){err(e)}};

// ---------- admin: approve people, monitor every tournament ----------
function vAdmin(){let U={},P={};const pl=()=>{const tb=[['p','people'],['t','tours']].map(([k,l])=>`<button class="btn sm ${AK===k?'on':''}" data-a=at data-k=${k}>${T(l)}</button>`).join('');let b;
 if(AK==='p')b=Object.entries(U).sort((a,c)=>(a[1].status==='pending'?0:1)-(c[1].status==='pending'?0:1)).map(([id,x])=>`<div class=card><div class=row><b>${esc(x.name)}</b><span class=badge>${T(x.role==='organizer'?'org':'sco')} · ${esc(x.status)}</span></div><small>${esc(x.em||'')}</small><div class=row>${x.status!=='approved'?`<button class="btn sm p" data-a=ap data-id=${id}>${T('appr')}</button>`:`<button class="btn sm" data-a=su data-id=${id}>${T('sus')}</button>`}</div></div>`).join('');
 else b=Object.entries(P).filter(([,x])=>x&&x.meta).map(([id,x])=>{const l=x.live&&x.live.st&&x.live.st!=='I'?x.live:0,o=U[x.meta.owner];return`<div class=card><div class=row><b>${esc(x.meta.name)}</b>${l?`<span class="badge live">${T('live')}</span>`:''}</div><small>${esc(o?o.name:'?')} · ${T('teams')} ${Object.keys(x.teams||{}).length} · ${T('res')} ${Object.keys(x.res||{}).length}</small>${l?`<div>${esc(l.A.n)} ${l.A.p}–${l.B.p} ${esc(l.B.n)}</div>`:''}<div class=row><a class="btn sm" href="#/t/${id}">${T('manage')}</a><a class="btn sm" target=_blank rel=noopener href="#/v/${id}">${T('pub')}</a>${x.meta.blog?`<a class="btn sm" target=_blank rel=noopener href="${esc(x.meta.blog)}">Blogspot</a>`:''}</div></div>`}).join('');
 $('#ls').innerHTML=`<div class=tabs>${tb}</div>${b||`<div class=card>${T('none')}</div>`}`};
 sh('<div id=ls></div>');on(V,'users',x=>{U=x||{};pl()});on(V,'pub',x=>{P=x||{};pl()});
 Object.assign(ac,{at(d){AK=d.k;pl()},
  ap:d=>F.update(RT(),{['users/'+d.id+'/status']:'approved',['roster/'+U[d.id].role+'/'+d.id]:U[d.id].name}).catch(err),
  su:d=>F.update(RT(),{['users/'+d.id+'/status']:'suspended',['roster/'+U[d.id].role+'/'+d.id]:null}).catch(err)})}

// ---------- scorer: request to score one tournament (organizer approves) ----------
function vJoin(id){let M,Q;const pl=()=>{if(M===undefined||Q===undefined)return;if(!M||!M.meta)return sh(`<div class=card>${T('denied')}</div>`);
 sh(`<div class=card><h2>${esc(M.meta.name)}</h2>${M.scorers&&M.scorers[u.uid]?`<p>${T('joined')}</p><a class="btn p big" href="#/s/${id}">${T('score')}</a>`:Q?`<p>${T('reqd')}</p>`:`<button class="btn p big" data-a=rq>${T('reqs')}</button>`}</div>`)};
 on(V,'pub/'+id,d=>{M=d||0;pl()});on(V,'req/'+id+'/'+u.uid,q=>{Q=q;pl()});ac.rq=()=>F.set(R('req/'+id+'/'+u.uid),pf.name).catch(err)}

// ---------- organizer: set up the tournament ----------
function vMan(id){let D={},K='s',RQ={};const P='pub/'+id+'/',num=(i,d)=>Math.max(0,+$(i).value||d);
 sh(`<div class=row><h2 id=tn></h2><a class="btn sm p" href="#/s/${id}">${T('score')}</a></div><div class=tabs id=tb></div><div id=bd></div><div id=ls></div>`);
 const FM={
  s:()=>{const m=D.meta,r=m.r||{};return`<div class=card><label>${T('tname')}<input id=n maxlength=60 value="${esc(m.name)}"></label><label>${T('venue')}<input id=v maxlength=60 value="${esc(m.venue||'')}"></label><label>${T('blog')}<input id=b type=url placeholder=https:// value="${esc(m.blog||'')}"></label><div class=row><label>${T('ns')}<input id=ns type=number min=1 step=2 value=${r.ns||3}></label><label>${T('pp')}<input id=pp type=number min=1 value=${r.pts||25}></label><label>${T('pd')}<input id=pd type=number min=1 value=${r.dec||15}></label></div><div class=row><label>${T('pc')}<input id=pc type=number min=0 value=${r.cap||0}></label><label>${T('pt')}<input id=pt type=number min=0 value=${r.to==null?2:r.to}></label><label class=row>${T('w2')}<input id=w2 type=checkbox ${r.w2?'checked':''}></label></div><button class="btn p" data-a=ms>${T('save')}</button></div>`},
  t:()=>`<div class=card><label>${T('paste')}<textarea id=tl rows=5></textarea></label><button class="btn p" data-a=ta>${T('add')}</button></div>`,
  f:()=>{const o=Object.entries(D.teams||{}).map(([i,x])=>`<option value=${i}>${esc(x.n)}`).join('');return`<div class=card><div class=row><label>${T('tA')}<select id=fa>${o}</select></label><label>${T('tB')}<select id=fb>${o}</select></label></div><label>${T('lbl')}<input id=fl maxlength=40></label><button class="btn p" data-a=fa>${T('add')}</button></div>`},
  c:()=>{const J=base+'#/join/'+id;return`<div class=card><label>${T('joinl')}<input readonly id=jl value="${esc(J)}"></label><button class=btn data-a=cpy data-i=jl>${T('copy')}</button></div>`},
  p:()=>{const p=D.promo||{},f=(k,l,t)=>t?`<label>${T(l)}<textarea id=p_${k} rows=3 maxlength=500>${esc(p[k]||'')}</textarea></label>`:`<label>${T(l)}<input id=p_${k} maxlength=300 value="${esc(p[k]||'')}"></label>`;return`<div class=card>${f('mt','pmt')}${f('mb','pmb',1)}${f('ml','pml')}${f('mu','pmu')}${f('tk','ptk',1)}${f('pz','ppz',1)}${f('bh','pbh')}${f('bb','pbb')}${f('bi','pbi')}<button class="btn p" data-a=ps>${T('save')}</button></div>`},
  h:()=>{const L=base+'#/v/'+id,E=`<iframe src="${L}" style="width:100%;height:900px;border:0" loading=lazy></iframe>`,SC=`<div data-vb="${id}"></div><script src="${base}embed.js" async></`+`script>`,OV=base+'overlay.html?t='+id+'&s=1';const cb=(i,l,v,t)=>`<label>${T(l)}${t?`<textarea readonly id=${i} rows=3>${esc(v)}</textarea>`:`<input readonly id=${i} value="${esc(v)}">`}</label><button class=btn data-a=cpy data-i=${i}>${T('copy')}</button>`;return`<div class=card>${cb('lk','link',L)}${cb('sc','scl',SC,1)}${cb('em','ifr',E,1)}${cb('ow','ovw',OV+'&v=wide')}${cb('ol','ovl',OV+'&v=land')}${cb('op','ovp',OV+'&v=port')}${cb('om','ovm',OV+'&v=mini')}${D.meta.blog?`<a class="btn p" target=_blank rel=noopener href="${esc(D.meta.blog)}">Blogspot</a>`:''}</div>`}};
 const pl=()=>{const rm=(a,i,n)=>`<button class="btn sm" data-a=${a} data-id=${i} data-n="${esc(n)}">${T('del')}</button>`;
  $('#ls').innerHTML=K==='t'?Object.entries(D.teams||{}).map(([i,x])=>`<div class=card><div class=row><b style="color:${esc(x.c)}">● ${esc(x.n)}</b>${rm('td',i,x.n)}</div></div>`).join(''):
  K==='f'?Object.entries(D.fix||{}).sort((a,b)=>a[1].o-b[1].o).map(([i,f])=>{const n=x=>D.teams&&D.teams[x]?D.teams[x].n:'?';return`<div class=card><div class=row><b>${esc(n(f.a))} vs ${esc(n(f.b))}</b><span class=badge>${esc(f.s)}</span></div><small>${esc(f.l||'')}</small>${f.s==='done'?'':rm('fd',i,n(f.a)+' vs '+n(f.b))}</div>`}).join(''):
  K==='c'?Object.entries(RQ).map(([i,n])=>`<div class=card><div class=row><b>${esc(n)}</b><span><button class="btn sm p" data-a=sa data-id=${i} data-n="${esc(n)}">${T('appr')}</button> ${rm('rj',i,n)}</span></div></div>`).join('')+Object.entries(D.scorers||{}).map(([i,n])=>`<div class=card><div class=row><b>${esc(n)}</b>${rm('sd',i,n)}</div></div>`).join(''):''};
 const tab=k=>{K=k;$('#tb').innerHTML=[['s','setup'],['t','teams'],['f','fix'],['c','scorers'],['p','content'],['h','share']].map(([c,l])=>`<button class="btn sm ${K===c?'on':''}" data-a=tab data-k=${c}>${T(l)}</button>`).join('');$('#bd').innerHTML=FM[k]();pl()};
 let first=1;on(V,'pub/'+id,d=>{D=d||{};if(!D.meta)return sh(`<div class=card>${T('denied')}</div>`);$('#tn').textContent=D.meta.name;if(first){first=0;tab(K)}else pl()});
 on(V,'req/'+id,q=>{RQ=q||{};if(K==='c'&&D.meta)pl()});
 Object.assign(ac,{tab:d=>tab(d.k),
  ms(){const n=$('#n').value.trim(),ns=num('#ns',3);if(!n||ns%2!==1)return toast(T('ns'));F.update(R(P+'meta'),{name:n,venue:$('#v').value.trim(),blog:$('#b').value.trim(),'r/ns':ns,'r/pts':num('#pp',25)||25,'r/dec':num('#pd',15)||15,'r/cap':num('#pc',0),'r/to':num('#pt',2),'r/w2':$('#w2').checked?1:0}).then(()=>toast(T('saved')),err)},
  ta(){const L=$('#tl').value.split('\n').map(s=>s.trim().slice(0,40)).filter(Boolean),o={},c=Object.keys(D.teams||{}).length;L.forEach((n,i)=>{o[F.push(R(P+'teams')).key]={n,c:PAL[(c+i)%PAL.length]}});if(L.length)F.update(R(P+'teams'),o).then(()=>{$('#tl').value=''},err)},
  td:async d=>{if(await ask(T('delq',d.n)+' '+T('delteam'),T('del')))F.remove(R(P+'teams/'+d.id)).catch(err)},
  fa(){const a=$('#fa').value,b=$('#fb').value;if(!a||!b||a===b)return toast(T('pick2'));F.push(R(P+'fix'),{a,b,l:$('#fl').value.trim(),s:'sched',o:now()}).then(()=>{$('#fl').value=''},err)},
  fd:async d=>{if(await ask(T('delq',d.n),T('del')))F.remove(R(P+'fix/'+d.id)).catch(err)},
  async sa(d){try{await F.set(R(P+'scorers/'+d.id),d.n);await F.set(R('mine/'+d.id+'/'+id),true);await F.remove(R('req/'+id+'/'+d.id))}catch(e){err(e)}},
  rj:d=>F.remove(R('req/'+id+'/'+d.id)).catch(err),
  ps(){const o={};['mt','mb','ml','mu','tk','pz','bh','bb','bi'].forEach(k=>o[k]=$('#p_'+k).value.trim());F.update(R(P+'promo'),o).then(()=>toast(T('saved')),err)},
  sd:async d=>{if(await ask(T('delq',d.n),T('del'))){try{await F.remove(R('mine/'+d.id+'/'+id));await F.remove(R(P+'scorers/'+d.id))}catch(e){err(e)}}},
  cpy:async d=>{const e=$('#'+d.i);try{await navigator.clipboard.writeText(e.value);toast(T('copied'))}catch(x){e.select()}}})}

// ---------- scoring: lease holder writes, everyone else is view-only ----------
function vScore(id){let M,L,m,mode='',hb,tk,undo=[];const P='pub/'+id+'/',holder=()=>!!L&&L.uid===u.uid&&L.exp>now(),live=()=>m&&m.st&&m.st!=='I';
 try{undo=JSON.parse(localStorage['vu_'+id]||'[]')}catch(e){}
 sh('<div id=sc></div>');
 const claim=async()=>{const mk=()=>({uid:u.uid,name:pf?pf.name:T('adm'),exp:now()+30000}),LR=R('lease/'+id);
  try{const r=await F.runTransaction(LR,c=>!c||c.uid===u.uid||c.exp<now()?mk():undefined);if(r.committed)return 1;
   if(!await ask(T('takeq',(r.snapshot.val()||{}).name),T('takeb')))return 0;await F.set(LR,mk());return 1}catch(e){err(e);return 0}};
 const save=()=>{localStorage['vu_'+id]=JSON.stringify(undo)};
 const put=n=>{n.v=(n.v||0)+1;m=n;paint();F.set(R(P+'live'),n).catch(err)};
 const mut=(fn,msg)=>{if(!holder()||!live())return;const o=cp(m),n=cp(m);fn(n);undo.push(o);undo=undo.slice(-30);save();put(n);if(msg)toast(msg,ac.ud)};
 const lab=(x,k)=>`<span>${esc(x.n)}${m.sv===k?' 🏐':''}</span>`;
 function board(){const i=info(m),h=m.h||[],n=h.length+1,ho=holder(),O=flip?['B','A']:['A','B'],st=m.st;
  const side=k=>{const x=m[k];return`<button class=tap style="--c:${esc(x.c)}" data-a=pt data-k=${k} ${ho&&st==='L'?'':'disabled'}>${lab(x,k)}<b>${x.p}</b><small>${T('sets')} ${x.s}</small></button>`};
  const bd=(i.mp?`<span class="badge hot">${T('mp')}</span>`:i.sp?`<span class="badge hot">${T('sp')}</span>`:'')+(i.dc?`<span class=badge>${T('deuce')}</span>`:'')+(i.sw?`<span class=badge>${T('cs')}</span>`:'');
  const to=k=>`<button class=btn data-a=to data-k=${k} ${ho&&st==='L'&&m[k].t>0?'':'disabled'}>${T('tout')} ${esc(m[k].n)} (${m[k].t})</button>`;
  const vo=ho?'':`<div class="card"><span>${L&&L.exp>now()?esc(T('view',L.name)):T('resume')}</span><button class="btn p" data-a=tk>${L&&L.exp>now()?T('take'):T('resume')}</button></div>`;
  let mid;if(st==='SW'){const k=m.A.p>m.B.p?'A':'B',w=m[k];mid=`<div class="card won"><h1>${T('swon',n)}</h1><div class=wn>${esc(w.n)}</div><div class=fs>${m.A.p}–${m.B.p}</div>${ho?`<button class="btn p big" data-a=cf>${w.s+1>=need(m.R)?T('cmw'):T('nextset',n+1)}</button><button class=btn data-a=ud>${T('uplast')}</button>`:''}</div>`}
  else if(st==='MW'){const w=m.A.s>m.B.s?m.A:m.B;mid=`<div class="card won"><h1>🏆 ${T('mwon')}</h1><div class=wn>${esc(w.n)}</div><div class=fs>${m.A.s}–${m.B.s}</div><div class=pills>${h.map((s,j)=>`<span class=pill>S${j+1} ${s[0]}-${s[1]}</span>`).join('')}</div>${ho?`<button class="btn p big" data-a=fin>${T('fin')}</button><button class=btn data-a=ud>${T('uplast')}</button>`:''}</div>`}
  else mid=`<div class=vs>${O.map(side).join('')}</div><div class=row>${bd}</div>`;
  return`${vo}<div class=card><div class=row><small>${m.st==='P'?'⏸ '+T('paused')+' · ':''}${esc(m.l||'')} ${T('set')} ${Math.min(n,m.R.ns)}/${m.R.ns}</small><span id=tc class=badge></span></div>${mid}</div><div class=card><div class=row>${to('A')}${to('B')}</div><div class=row><button class="btn sm" data-a=ss ${ho&&st==='L'?'':'disabled'}>${T('ss')}</button><button class="btn sm" data-a=pa ${ho&&(st==='L'||st==='P')?'':'disabled'}>${st==='P'?T('resume2'):T('pause')}</button><button class="btn sm" data-a=fl>${T('flip')}</button><button class="btn sm" data-a=ud ${ho&&undo.length?'':'disabled'}>↶ ${T('undo')}</button><button class="btn sm" data-a=rl ${ho?'':'disabled'}>${T('rules')}</button></div></div>`}
 function setup(){const tm=Object.entries(M.teams||{}),r=(M.meta&&M.meta.r)||{},fx=Object.entries(M.fix||{}).filter(([,f])=>f.s==='sched').sort((a,b)=>a[1].o-b[1].o),nm=i=>M.teams&&M.teams[i]?M.teams[i].n:'?',o=tm.map(([i,x])=>`<option value=${i}>${esc(x.n)}`).join('');
  if(tm.length<2)return`<div class=card>${T('need2')}</div>`;
  return`<div class=card><h3>${T('start')}</h3><label>${T('fixture')}<select id=fx><option value="">${T('custom')}${fx.map(([i,f])=>`<option value=${i}>${esc(f.l||'')} ${esc(nm(f.a))} vs ${esc(nm(f.b))}`).join('')}</select></label><div class=row><label>${T('tA')}<select id=ta>${o}</select></label><label>${T('tB')}<select id=tb>${o}</select></label></div><div class=row><label>${T('ns')}<input id=ns type=number min=1 step=2 value=${r.ns||3}></label><label>${T('pp')}<input id=pp type=number min=1 value=${r.pts||25}></label><label>${T('pd')}<input id=pd type=number min=1 value=${r.dec||15}></label></div><div class=row><label>${T('pc')}<input id=pc type=number min=0 value=${r.cap||0}></label><label>${T('pt')}<input id=pt type=number min=0 value=${r.to==null?2:r.to}></label><label>${T('serve')}<select id=sv><option value=A>${T('tA')}<option value=B>${T('tB')}</select></label><label class=row>${T('w2')}<input id=w2 type=checkbox ${r.w2==null||r.w2?'checked':''}></label></div><button class="btn p big" data-a=go>${T('start')}</button></div>`}
 function paint(){const e=$('#sc');if(!M||!e)return;if(live()){mode='b';e.innerHTML=board()}else if(mode!=='s'){mode='s';e.innerHTML=setup();const b=$('#tb');if(b)b.selectedIndex=1}}
 A.onchange=e=>{if(e.target.id==='fx'){const f=(M.fix||{})[e.target.value];if(f){$('#ta').value=f.a;$('#tb').value=f.b}}};
 on(V,'pub/'+id,d=>{M=d||{};m=M.live;if(!M.meta)return sh(`<div class=card>${T('denied')}</div>`);paint()});
 on(V,'lease/'+id,l=>{const was=holder();L=l;if(was&&!holder()&&l&&l.uid!==u.uid)toast(T('lost',l.name));paint()});
 hb=setInterval(()=>{if(holder())F.update(R('lease/'+id),{exp:now()+30000}).catch(()=>{})},10000);   // only the holder ever writes
 tk=setInterval(()=>{const e=$('#tc');if(e)e.textContent=m&&m.to&&m.to.e>now()?'⏱ '+Math.ceil((m.to.e-now())/1000)+'s':''},500);
 V.push(()=>{clearInterval(hb);clearInterval(tk)});
 const q=s=>$(s).value;
 Object.assign(ac,{
  async go(){const a=q('#ta'),b=q('#tb');if(!a||!b||a===b)return toast(T('pick2'));if(!await claim())return;
   const r={ns:Math.max(1,+q('#ns')||3),pts:+q('#pp')||25,dec:+q('#pd')||15,w2:$('#w2').checked?1:0,cap:+q('#pc')||0,to:+q('#pt')||0},fx=q('#fx'),f=q('#sv'),ta=M.teams[a],tb=M.teams[b];
   if(r.ns%2===0)r.ns++;undo=[];save();
   const n={id:now()+'',fx,a,b,st:'L',R:r,f,sv:f,l:fx&&M.fix[fx]?M.fix[fx].l||'':'',A:{n:ta.n,c:ta.c,s:0,p:0,t:r.to},B:{n:tb.n,c:tb.c,s:0,p:0,t:r.to},v:1},o={};
   o[P+'live']=n;if(fx)o[P+'fix/'+fx+'/s']='live';m=n;F.update(RT(),o).catch(err)},
  pt(d){const k=d.k,o=k==='A'?'B':'A';mut(n=>{n[k].p++;n.sv=k;if(won(n[k].p,n[o].p,n))n.st='SW'},T('pt',m[k].n))},
  cf(){mut(n=>{const a=n.A,b=n.B,h=n.h||[];h.push([a.p,b.p]);n.h=h;(a.p>b.p?a:b).s++;a.p=b.p=0;a.t=b.t=n.R.to;n.f=n.f==='A'?'B':'A';n.sv=n.f;n.st=Math.max(a.s,b.s)>=need(n.R)?'MW':'L';delete n.to})},
  to(d){mut(n=>{const x=n[d.k];if(x.t>0){x.t--;n.to={k:d.k,e:now()+30000}}})},
  ss(){mut(n=>{n.sv=n.sv==='A'?'B':'A'})},
  pa(){mut(n=>{n.st=n.st==='P'?'L':'P';if(n.st==='L')rederive(n)})},
  fl(){flip=!flip;paint()},
  ud(){if(!holder()||!undo.length)return;const s=undo.pop();if(s.id!==(m&&m.id))return;save();s.v=m.v;put(s)},
  tk:async()=>{if(await claim())paint()},
  async rl(){const r=m.R,x=await sheet(`<form method=dialog><h3>${T('rules')}</h3><div class=row><label>${T('ns')}<input id=ns type=number min=1 step=2 value=${r.ns}></label><label>${T('pp')}<input id=pp type=number min=1 value=${r.pts}></label><label>${T('pd')}<input id=pd type=number min=1 value=${r.dec}></label></div><div class=row><label>${T('pc')}<input id=pc type=number min=0 value=${r.cap||0}></label><label>${T('pt')}<input id=pt type=number min=0 value=${r.to}></label><label class=row>${T('w2')}<input id=w2 type=checkbox ${r.w2?'checked':''}></label></div><div class=row><button class=btn value=0 formnovalidate>${T('cancel')}</button><button class="btn p" value=1>${T('save')}</button></div></form>`);
   if(x.v!=='1')return;const ns=+x.q('#ns').value||r.ns;mut(n=>{n.R={ns:ns%2?ns:ns+1,pts:+x.q('#pp').value||r.pts,dec:+x.q('#pd').value||r.dec,w2:x.q('#w2').checked?1:0,cap:+x.q('#pc').value||0,to:+x.q('#pt').value||0};rederive(n)})},
  async fin(){if(!holder())return;const rid=F.push(R(P+'res')).key,o={};
   o[P+'res/'+rid]={a:m.a,b:m.b,sa:m.A.s,sb:m.B.s,h:m.h||[],ts:now(),by:pf?pf.name:T('adm')};o[P+'live']={st:'I'};o['lease/'+id]=null;
   if(m.fx){o[P+'fix/'+m.fx+'/s']='done';o[P+'fix/'+m.fx+'/r']=rid}
   try{await F.update(RT(),o);undo=[];localStorage.removeItem('vu_'+id);toast(T('saved'));location.hash='#/'}catch(e){err(e)}}})}

fb(1).then(f=>{F=f;F.onAuthStateChanged(F.auth,x=>{u=x;pf=ad=undefined;clr(S);if(!x){go();return}
 if(x.emailVerified)F.set(R('admins/'+x.uid),true).catch(()=>{});   // succeeds only for the admin UID already in the rules
 on(S,'admins/'+x.uid,v=>{ad=v!==null;go()});on(S,'users/'+x.uid,v=>{pf=v||0;go()})});
 u=F.auth.currentUser||undefined;if(u===undefined)setTimeout(()=>{if(u===undefined){u=null;go()}},4000)}).catch(x=>sh('<div class=card>⚠ '+esc(x.message)+'</div>'));
