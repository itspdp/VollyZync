/* Blogspot widget. Paste in a post (HTML view):  <div data-vb="TOURNAMENT_ID"></div><script src="https://YOU.github.io/REPO/embed.js" async></script>  */
(async()=>{const U=new URL(document.currentScript.src),els=[...document.querySelectorAll('[data-vb]')];if(!els.length)return;
 const[v,V]=await Promise.all(['lib.js','view.js'].map(f=>import(new URL(f,U).href)));
 for(const el of els){if(el.shadowRoot)continue;const r=el.attachShadow({mode:'open'});
  r.innerHTML=`<style>${V.CSS}</style><div class=w><div class=row><b id=ti>🏐</b><span id=lg></span></div><div id=hero aria-live=polite></div><div id=pr></div><div class=tabs id=tb></div><div id=bd></div><small id=dl></small></div>`;
  const paint=V.mount(r,el.dataset.vb,m=>{r.querySelector('#ti').textContent='🏐 '+m.name});
  r.querySelector('#lg').append(v.langBtn(paint))}})();
