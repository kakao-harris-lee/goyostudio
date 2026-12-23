import './globals.css';

import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { LayerProvider } from '@astryxdesign/core/Layer';
import koKR from '@astryxdesign/core/locales/ko-KR.generated.js';
import { Theme } from '@astryxdesign/core/theme';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { themes, defaultThemeSlug } from './astryx-themes';
import { navigate, readRoute } from './lib/route';
import { LAST_STUDIO_KEY, storeGet } from './lib/storage';

navigate({ studio: readRoute().studio || String(storeGet(LAST_STUDIO_KEY) ?? '') }, true);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}>
        <LayerProvider>
          <App />
        </LayerProvider>
      </InternationalizationProvider>
    </Theme>
  </StrictMode>,
);
