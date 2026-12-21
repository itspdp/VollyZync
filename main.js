// One site, two modes. #/v/<id> = public score page (no sign-in, no Firebase SDK). Everything else = the signed-in app.
import{T,langBtn,footer,toast}from'./lib.js';
const $=s=>document.querySelector(s),H=()=>location.hash.split('/'),pub=()=>H()[1]==='v'&&H()[2],was=!!pub();footer();
addEventListener('hashchange',()=>{if(!!pub()!==was)location.reload()});
if(was){const id=H()[2];$('#app').innerHTML=`<div id=hero aria-live=polite></div><div id=pr></div><div class=tabs id=tb></div><div id=bd class=grid></div><small id=dl class=mut></small><div class=row><button class=btn id=sh>↗ ${T('share')}</button></div>`;
 import('./view.js').then(({mount})=>{const paint=mount(document,id,m=>{$('#ttl').lastChild.textContent=m.name;document.title=m.name});$('#lg').append(langBtn(paint))});
 $('#sh').onclick=async()=>{try{navigator.share?await navigator.share({title:document.title,url:location.href}):(await navigator.clipboard.writeText(location.href),toast(T('copied')))}catch(e){}}}
else import('./app.js');
