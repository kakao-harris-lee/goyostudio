import { AppShell } from '@astryxdesign/core/AppShell';
import { Banner } from '@astryxdesign/core/Banner';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { VStack } from '@astryxdesign/core/VStack';
import { lazy, useEffect, useState } from 'react';
import { api, ApiError, onAuthRequired } from './lib/api';
import { leaveFailedStudio, useRoute } from './lib/route';
import { LAST_STUDIO_KEY, RECENT_STUDIOS_KEY, recentStudios, storeSet } from './lib/storage';
import type { Product, Studio } from './lib/types';
import { useErrorToast } from './lib/useErrorToast';
import { LoadBoundary, loading } from './shared/LoadBoundary';
import { Home } from './student/Home';
import { StudentFrame } from './student/StudentFrame';
import { StudentScreens } from './student/StudentScreens';

const InstructorFrame = lazy(() =>
  import('./instructor/InstructorFrame').then((m) => ({ default: m.InstructorFrame })),
);

export function App() {
  const { mode, studio: code, tab } = useRoute();
  const showError = useErrorToast();
  const [loaded, setLoaded] = useState<{ studio: Studio; products: Product[]; isInstructor: boolean } | null>(null);
  const current = loaded?.studio.code === code ? loaded : null;
  const studio = current?.studio;

  useEffect(() => onAuthRequired((message) => showError(message, 'auth-required')), [showError]);

  useEffect(() => {
    if (!code) return;
    let stale = false;
    (async () => {
      try {
        const found = await api<Studio>('/api/public/studio');
        const products = await api<Product[]>('/api/public/products');
        const isInstructor = await api<{ authenticated: boolean }>('/api/auth/me').then(
          (me) => me.authenticated,
          () => false,
        );
        if (stale) return;
        const { name } = found;
        storeSet(LAST_STUDIO_KEY, code);
        storeSet(RECENT_STUDIOS_KEY, [{ code, name }, ...recentStudios().filter((r) => r.code !== code)].slice(0, 5));
        setLoaded({ studio: found, products, isInstructor });
      } catch (e) {
        if (stale) return;
        showError((e as Error).message, 'studio-load');
        leaveFailedStudio(e instanceof ApiError && e.status === 404);
      }
    })();
    return () => {
      stale = true;
    };
  }, [code, showError]);

  if (!code) {
    return (
      <StudentFrame mode={mode}>
        <Home />
      </StudentFrame>
    );
  }

  const demoNote = studio?.is_demo && (
    <Banner status="info" title="누구나 볼 수 있는 데모입니다. 실제 개인정보를 입력하지 마세요." />
  );
  const content = current ? (
    <VStack gap={4}>
      {demoNote}
      {mode === 'admin' ? (
        <EmptyState title="준비 중인 화면이에요" />
      ) : (
        <StudentScreens
          key={current.studio.code}
          studio={current.studio}
          products={current.products}
          isInstructor={current.isInstructor}
          mode={mode}
        />
      )}
    </VStack>
  ) : (
    loading
  );

  return mode === 'admin' ? (
    <LoadBoundary
      frame={(failure) => (
        <AppShell mobileNav={false} variant="wash">
          {failure}
        </AppShell>
      )}
    >
      <InstructorFrame studioName={studio?.name} tab={tab}>
        {content}
      </InstructorFrame>
    </LoadBoundary>
  ) : (
    <StudentFrame studioName={studio?.name} mode={mode}>
      {content}
    </StudentFrame>
  );
}
