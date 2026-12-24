import './globals.css';

import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { LayerProvider } from '@astryxdesign/core/Layer';
import koKR from '@astryxdesign/core/locales/ko-KR.generated.js';
import { Theme } from '@astryxdesign/core/theme';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { themes, defaultThemeSlug } from './astryx-themes';
import type { LegalPath } from './legal/LegalPage';
import { navigate, readRoute } from './lib/route';
import { captureSocialResult } from './lib/social';
import { LAST_STUDIO_KEY, storeGet, storeSet } from './lib/storage';
import { lazyScreen, LoadBoundary } from './shared/LoadBoundary';

// 토스트가 대화상자의 아래 버튼을 가리지 않게 위에 띄우고, 머리줄만큼 내린다
const toastInset = { blockStart: 'calc(var(--size-element-lg) + var(--spacing-4))' };

// 코드가 붙지 않은 옛 키에는 이름과 전화 뒤 4자리가 남아 있을 수 있다
for (const key of ['goyo_last_member', 'goyo_trial']) storeSet(key, null);

const LegalPage = lazyScreen(() => import('./legal/LegalPage').then((m) => m.LegalPage));
const SupportPage = lazyScreen(() => import('./legal/SupportPage').then((m) => m.SupportPage));
const legalPath = ['/terms', '/privacy'].includes(location.pathname) ? (location.pathname as LegalPath) : null;
const outside = legalPath ? <LegalPage path={legalPath} /> : location.pathname === '/support' ? <SupportPage /> : null;

// 약관·문의 주소를 스튜디오 코드로 읽어 고쳐 쓰지 않게 건너뛴다
if (!outside) {
  // 소셜 로그인에서 홈으로 돌아온 사람을 마지막 스튜디오로 보내면 안내를 못 본다
  const lastStudio = captureSocialResult() ? '' : String(storeGet(LAST_STUDIO_KEY) ?? '');
  navigate({ studio: readRoute().studio || lastStudio }, true);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}>
        <LayerProvider inset={toastInset} toast={{ position: 'topEnd' }}>
          {outside ? <LoadBoundary>{outside}</LoadBoundary> : <App />}
        </LayerProvider>
      </InternationalizationProvider>
    </Theme>
  </StrictMode>,
);
