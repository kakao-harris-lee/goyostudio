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
  if (replace || unchanged) history.replaceState(history.state, '', url);
  else history.pushState({ fromHome: !readRoute().studio }, '', url);
  dispatchEvent(new PopStateEvent('popstate'));
}

let introCheck = false;
export const isIntroCheckPending = () => introCheck;

// 홈에서 고른 스튜디오는 소개가 비었으면 출석 화면으로 보낸다. 소개를 두 번 부르지 않으려고 판단은 소개 화면이 한다
export function openStudioAbout(studio: string) {
  navigate({ studio, mode: 'about' });
  introCheck = true;
}

export function showHome() {
  storeSet(LAST_STUDIO_KEY, null);
  navigate({ studio: '' });
}

export function leaveFailedStudio(forgetLast: boolean) {
  if (forgetLast) storeSet(LAST_STUDIO_KEY, null);
  // 홈에서 고른 스튜디오면 되돌아가야 방문 기록에 홈이 두 번 쌓이지 않는다
  if (history.state?.fromHome) history.back();
  else navigate({ studio: '' }, true);
}

// navigate가 직접 쏘는 popstate(isTrusted=false)와 달리 뒤로 가기로 온 홈은 새로고침 때 자동 진입하지 않아야 한다
addEventListener('popstate', (e) => {
  introCheck = false;
  if (e.isTrusted && !readRoute().studio) storeSet(LAST_STUDIO_KEY, null);
});

function subscribe(onChange: () => void) {
  addEventListener('popstate', onChange);
  return () => removeEventListener('popstate', onChange);
}

export function useRoute() {
  const search = useSyncExternalStore(subscribe, () => location.search);
  return useMemo(() => parseRoute(search), [search]);
}
