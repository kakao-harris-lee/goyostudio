import { useMemo, useSyncExternalStore } from 'react';
import { LAST_STUDIO_KEY, storeSet } from './storage';

const MODES = ['qr', 'trial', 'register', 'about', 'pass', 'admin'] as const;
const ADMIN_TABS = ['care', 'schedule', 'members', 'message', 'history', 'settings'] as const;

export type Mode = (typeof MODES)[number];
export type AdminTab = (typeof ADMIN_TABS)[number];
export type Route = { mode: Mode; studio: string; tab: AdminTab };

const STUDIO_PATH = /^\/([a-z0-9-]+)(?:\/(trial|register|about|pass|admin)?)?$/;

// 이미 인쇄·공유한 ?mode=…&studio=… 주소도 읽는다
function parseRoute({ pathname, search }: { pathname: string; search: string }): Route {
  const params = new URLSearchParams(search);
  const path = STUDIO_PATH.exec(pathname);
  const mode = (path ? (path[2] ?? 'qr') : params.get('mode')) as Mode;
  const studio = path ? path[1] : (params.get('studio') ?? '').trim().toLowerCase();
  const tab = params.get('tab') as AdminTab;
  return {
    mode: MODES.includes(mode) ? mode : 'qr',
    studio: /^[a-z0-9-]*$/.test(studio) ? studio : '',
    tab: ADMIN_TABS.includes(tab) ? tab : 'care',
  };
}

export const readRoute = () => parseRoute(location);

// 강사 화면 밖의 주소에는 tab이 없어서, 돌아올 때 쓸 값을 따로 들고 있는다
let lastTab = readRoute().tab;

export function navigate(next: Partial<Route>, replace = false) {
  const current = readRoute();
  const { mode, studio, tab } = { ...current, tab: current.mode === 'admin' ? current.tab : lastTab, ...next };
  const params = new URLSearchParams(location.search);
  params.delete('mode');
  params.delete('studio');
  if (studio && mode === 'admin') {
    params.set('tab', tab);
    lastTab = tab;
  } else params.delete('tab');
  const path = studio ? `/${studio}/${mode === 'qr' ? '' : mode}` : '/';
  const url = params.size ? `${path}?${params}` : path;
  const unchanged = url === location.pathname + location.search;
  // 덮어 연 로그인을 덮어쓰면 같은 주소가 히스토리에 두 번 남는다
  if (unchanged && !replace && history.state?.login) return history.back();
  if (replace || unchanged) history.replaceState(history.state?.login ? null : history.state, '', url);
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

// 로그인 화면은 주소를 바꾸지 않고 덮어 열되 뒤로 가기로 닫혀야 한다
function pushLogin(linkHint?: string) {
  history.pushState({ login: true, linkHint }, '', location.pathname + location.search);
  dispatchEvent(new PopStateEvent('popstate'));
}

// 버튼의 onClick에 그대로 넘기므로 인자를 받지 않는다
export const openLogin = () => pushLogin();
export const openLoginToLink = (provider: string) => pushLogin(provider);

export const useLoginOpened = () => useSyncExternalStore(subscribe, () => !!history.state?.login);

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
  const route = readRoute();
  if (route.mode === 'admin') lastTab = route.tab;
  if (e.isTrusted && !route.studio) storeSet(LAST_STUDIO_KEY, null);
});

function subscribe(onChange: () => void) {
  addEventListener('popstate', onChange);
  return () => removeEventListener('popstate', onChange);
}

export function useRoute() {
  const href = useSyncExternalStore(subscribe, () => location.href);
  return useMemo(() => parseRoute(new URL(href)), [href]);
}
