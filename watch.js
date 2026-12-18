// Public viewers read the tournament over plain HTTPS, no Firebase SDK.
// Free plan allows 100 live connections, so only a share of viewers stream; the rest poll the tiny live node.
const SHARE=0.12;            // fraction of viewers that stream (about 85 of 700, keeps ~15 connections free for scorers and OBS)
export async function watch(tid,cb,mode=()=>{},o={}){
 const cfg=await(await fetch(new URL('firebase-config.json',import.meta.url))).json(),B=cfg.databaseURL.replace(/\/$/,'')+'/v2/pub/'+tid;
 let D={},es=null,tm=0,full=0,hid=0;const stream=o.stream||Math.random()<SHARE;
 const put=(p,v)=>{const k=p.split('/').filter(Boolean);if(!k.length)D=v||{};else{let n=D;for(const x of k.slice(0,-1)){if(typeof n[x]!=='object'||!n[x])n[x]={};n=n[x]}if(v===null)delete n[k[k.length-1]];else n[k[k.length-1]]=v}cb(D)};
 const poll=()=>{es=null;mode('poll');const tick=async()=>{if(hid)return;try{if(Date.now()-full>30000){full=Date.now();D=await(await fetch(B+'.json',{cache:'no-store'})).json()||{}}else{const l=await(await fetch(B+'/live.json',{cache:'no-store'})).json();if(l)D.live=l;else delete D.live}cb(D)}catch(e){}
   const s=D.live&&D.live.st;tm=setTimeout(tick,(s==='L'||s==='SW'?3000:s==='P'?15000:60000)*(.8+Math.random()*.4))};tick()};
 const open=()=>{es=new EventSource(B+'.json');
  es.addEventListener('put',e=>{const x=JSON.parse(e.data);put(x.path,x.data)});
  es.addEventListener('patch',e=>{const x=JSON.parse(e.data);for(const k in x.data)put(x.path+'/'+k,x.data[k])});
  es.onopen=()=>mode('stream');es.onerror=()=>{if(es&&es.readyState===2){es.close();poll()}};
  setTimeout(()=>{if(es&&es.readyState!==1){es.close();poll()}},8000)};   // refused or slow: fall back to polling
 const start=()=>{hid=0;full=0;stream?open():poll()};
 document.addEventListener('visibilitychange',()=>{if(document.hidden){hid=1;clearTimeout(tm);if(es){es.close();es=null}}else start()});
 start()}
