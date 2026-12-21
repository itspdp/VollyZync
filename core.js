// core: Firebase loader, language toggle, escaping, server clock. Shared by every page.
const CREDIT='Made by Pranay',SDK='13.4.0';let off=0,L=localStorage.vbLang==='hi'?'hi':'en',P;
export const now=()=>Date.now()+off,lang=()=>L;
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const footer=()=>{const f=document.querySelector('footer.cr');if(f)f.textContent=CREDIT};
export function langBtn(cb){const b=document.createElement('button');b.className='btn sm';b.setAttribute('aria-label','Language');
 const s=()=>{b.textContent=L==='en'?'हिंदी':'EN';document.documentElement.lang=L};s();
 b.onclick=()=>{L=L==='en'?'hi':'en';localStorage.vbLang=L;s();cb&&cb()};return b}
// signed-in pages load the Firebase SDK here; public pages never do (see watch.js)
export const fb=auth=>P=P||(async()=>{const c=await(await fetch(new URL('firebase-config.json',import.meta.url))).json(),B='https://www.gstatic.com/firebasejs/'+SDK+'/';
 const[a,d,u]=await Promise.all([import(B+'firebase-app.js'),import(B+'firebase-database.js'),auth?import(B+'firebase-auth.js'):{}]),app=a.initializeApp(c),o={...a,...d,...u,db:d.getDatabase(app)};
 if(auth)o.auth=u.getAuth(app);d.onValue(d.ref(o.db,'.info/serverTimeOffset'),s=>{off=s.val()||0});return o})();
