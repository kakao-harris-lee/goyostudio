import { AppShell } from '@astryxdesign/core/AppShell';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Spinner } from '@astryxdesign/core/Spinner';
import { VStack } from '@astryxdesign/core/VStack';
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, onAuthRequired } from './lib/api';
import { leaveFailedStudio, useRoute } from './lib/route';
import { LAST_STUDIO_KEY, RECENT_STUDIOS_KEY, recentStudios, storeSet } from './lib/storage';
import type { Product, Studio } from './lib/types';
import { useErrorToast } from './lib/useErrorToast';
import { Home } from './student/Home';
import { StudentFrame } from './student/StudentFrame';
import { StudentScreens } from './student/StudentScreens';

const InstructorFrame = lazy(() =>
  import('./instructor/InstructorFrame').then((m) => ({ default: m.InstructorFrame })),
);

const loading = (
  <Center>
    <Spinner />
  </Center>
);

// lazy chunk를 받지 못한 오류는 잡지 않으면 화면 전체가 비고, React는 오류 경계를 클래스로만 만들 수 있다
class InstructorLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <AppShell mobileNav={false} variant="wash">
        <EmptyState
          title="화면을 불러오지 못했어요"
          actions={<Button label="다시 불러오기" variant="primary" size="lg" onClick={() => location.reload()} />}
        />
      </AppShell>
    );
  }
}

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
    <InstructorLoadBoundary>
      <Suspense fallback={loading}>
        <InstructorFrame studioName={studio?.name} tab={tab}>
          {content}
        </InstructorFrame>
      </Suspense>
    </InstructorLoadBoundary>
  ) : (
    <StudentFrame studioName={studio?.name} mode={mode}>
      {content}
    </StudentFrame>
  );
}
