import { useMemo, useSyncExternalStore } from 'react';
import { LAST_STUDIO_KEY, storeSet } from './storage';

const MODES = ['qr', 'trial', 'register', 'about', 'pass', 'admin'] as const;
const ADMIN_TABS = ['care', 'schedule', 'members', 'message', 'history', 'settings'] as const;

export type Mode = (typeof MODES)[number];
export type AdminTab = (typeof ADMIN_TABS)[number];
export type Route = { mode: Mode; studio: string; tab: AdminTab };

function parseRoute(search: string): Route {
  const params = new URLSearchParams(search);
  const mode = params.get('mode') as Mode;
  const tab = params.get('tab') as AdminTab;
  return {
    mode: MODES.includes(mode) ? mode : 'qr',
    studio: (params.get('studio') ?? '').trim().toLowerCase(),
    tab: ADMIN_TABS.includes(tab) ? tab : 'care',
  };
}

export const readRoute = () => parseRoute(location.search);

export function navigate(next: Partial<Route>, replace = false) {
  const { mode, studio, tab } = { ...readRoute(), ...next };
  const params = new URLSearchParams(location.search);
  if (studio) {
    params.set('mode', mode);
    params.set('studio', studio);
  } else {
    params.delete('mode');
    params.delete('studio');
  }
  if (studio && mode === 'admin') params.set('tab', tab);
  else params.delete('tab');
  const url = params.size ? `?${params}` : location.pathname;
  const unchanged = url === (location.search || location.pathname);
  history[replace || unchanged ? 'replaceState' : 'pushState'](null, '', url);
  dispatchEvent(new PopStateEvent('popstate'));
}

export function showHome(forgetLast = true, replace = false) {
  if (forgetLast) storeSet(LAST_STUDIO_KEY, null);
  navigate({ studio: '' }, replace);
}

function subscribe(onChange: () => void) {
  addEventListener('popstate', onChange);
  return () => removeEventListener('popstate', onChange);
}

export function useRoute() {
  const search = useSyncExternalStore(subscribe, () => location.search);
  return useMemo(() => parseRoute(search), [search]);
}
