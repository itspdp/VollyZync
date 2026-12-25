/**
 * Hash router with in-app history stack & logical parent fallback for Back button support.
 */
const navHistory = [];

export function parseHash(rawHash = window.location.hash) {
  const stripped = String(rawHash || '#/').replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = stripped.split('?');
  const normalized = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const segments = normalized.split('/').filter(Boolean).map(decodeURIComponent);
  const query = Object.fromEntries(new URLSearchParams(queryPart));
  return { path: normalized, segments, query };
}

export function navigate(hashPath) {
  const target = hashPath.startsWith('#') ? hashPath : `#${hashPath}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

export function getParentHash(route) {
  const [s0, s1, s2] = route.segments;
  if (!s0) return '#/';
  if (s0 === 't' && s1 && s2) return `#/t/${encodeURIComponent(s1)}`;
  if (s0 === 't') return '#/';
  if (s0 === 'scorer' && s1 && s2) return `#/scorer/${encodeURIComponent(s1)}`;
  if (s0 === 'scorer' && s1) return '#/scorer';
  if (s0 === 'organiser' && s1 && s2) return `#/organiser/${encodeURIComponent(s1)}`;
  if (s0 === 'admin' && s1 && s1 !== 'tournaments') return '#/admin/tournaments';
  return '#/';
}

export function goBack() {
  if (navHistory.length > 1) {
    navHistory.pop(); // remove current
    const prev = navHistory[navHistory.length - 1];
    if (prev && prev !== window.location.hash) {
      window.location.hash = prev;
      return;
    }
  }
  const cur = parseHash(window.location.hash);
  navigate(getParentHash(cur));
}

export function startRouter(onRoute) {
  const handle = () => {
    const h = window.location.hash || '#/';
    if (navHistory[navHistory.length - 1] !== h) {
      navHistory.push(h);
      if (navHistory.length > 40) navHistory.shift();
    }
    onRoute(parseHash(h));
  };
  window.addEventListener('hashchange', handle);
  handle();
  return () => window.removeEventListener('hashchange', handle);
}
