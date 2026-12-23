import { AppShell } from '@astryxdesign/core/AppShell';
import { Banner } from '@astryxdesign/core/Banner';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, onAuthRequired } from './lib/api';
import {
  leaveFailedStudio,
  navigate,
  openLogin,
  readRoute,
  showHome,
  useLoginOpened,
  useRoute,
} from './lib/route';
import { LAST_STUDIO_KEY, RECENT_STUDIOS_KEY, recentStudios, storeSet } from './lib/storage';
import type { DashboardStudio, Product, Studio } from './lib/types';
import { useErrorToast } from './lib/useErrorToast';
import { lazyScreen, LoadBoundary, loading } from './shared/LoadBoundary';
import { Home } from './student/Home';
import { StudentFrame } from './student/StudentFrame';
import { StudentScreens } from './student/StudentScreens';

const InstructorApp = lazyScreen(() => import('./instructor/InstructorApp').then((m) => m.InstructorApp));
const Login = lazyScreen(() => import('./instructor/Login').then((m) => m.Login));
const CreateStudio = lazyScreen(() => import('./instructor/CreateStudio').then((m) => m.CreateStudio));

export function App() {
  const { mode, studio: code, tab } = useRoute();
  const showError = useErrorToast();
  const [loaded, setLoaded] = useState<{ studio: Studio; products: Product[]; isInstructor: boolean } | null>(null);
  const current = loaded?.studio.code === code ? loaded : null;
  const studio = current?.studio;
  const loginOpened = useLoginOpened();
  const [creating, setCreating] = useState(false);

  const setInstructor = useCallback((target: string, isInstructor: boolean) => {
    setLoaded((prev) => (prev?.studio.code === target ? { ...prev, isInstructor } : prev));
  }, []);

  const applyStudio = useCallback((next: DashboardStudio) => {
    setLoaded((prev) =>
      prev?.studio.code === next.code
        ? { ...prev, studio: { ...prev.studio, ...next, verified: next.status === 'VERIFIED' } }
        : prev,
    );
  }, []);

  useEffect(
    () =>
      onAuthRequired((message, target) => {
        if (target !== readRoute().studio) return;
        setInstructor(target, false);
        showError(message, 'auth-required');
      }),
    [showError, setInstructor],
  );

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

  // 다른 탭에서 로그인했을 수 있어 강사 화면에 들어올 때마다 다시 확인한다
  useEffect(() => {
    if (mode !== 'admin' || !current || current.isInstructor) return;
    api<{ authenticated: boolean }>('/api/auth/me').then(
      (me) => me.authenticated && setInstructor(code, true),
      (e) => showError((e as Error).message),
    );
  }, [mode, code]); // current가 바뀔 때는 방금 확인한 값이라 다시 묻지 않는다

  const enterAsInstructor = (next: Studio) => {
    setInstructor(next.code, true);
    navigate({ studio: next.code, mode: 'admin' }, loginOpened);
  };

  // 화면이 바뀌어도 입력이 남도록 모든 분기에서 첫 자식으로 둔다
  const createWizard = creating && (
    <LoadBoundary onHome={() => setCreating(false)}>
      <CreateStudio onClose={() => setCreating(false)} onCreated={enterAsInstructor} />
    </LoadBoundary>
  );

  const login = (
    <LoadBoundary>
      <Login
        hasStudio={!!code}
        onLogin={enterAsInstructor}
        onBack={() => (code ? navigate({ mode: 'qr' }) : showHome())}
      />
    </LoadBoundary>
  );

  if (!code) {
    return (
      <>
        {createWizard}
        <StudentFrame mode={mode}>
          {loginOpened ? login : <Home onCreate={() => setCreating(true)} onLogin={openLogin} />}
        </StudentFrame>
      </>
    );
  }

  if (!loginOpened && mode === 'admin' && !(current && !current.isInstructor)) {
    return (
      <>
        {createWizard}
        <LoadBoundary
          frame={(failure) => (
            <AppShell mobileNav={false} variant="wash">
              {failure}
            </AppShell>
          )}
        >
          <InstructorApp
            studio={studio}
            tab={tab}
            onStudio={applyStudio}
            onLoggedOut={(target) => setInstructor(target, false)}
            onCreate={() => {
              // 데모로 돌아올 수 있게 마지막 스튜디오는 지우지 않는다
              navigate({ studio: '' });
              setCreating(true);
            }}
          />
        </LoadBoundary>
      </>
    );
  }

  const showLogin = loginOpened || mode === 'admin';
  return (
    <>
      {createWizard}
      <StudentFrame studioName={studio?.name} mode={showLogin ? 'admin' : mode} isInstructor={current?.isInstructor}>
        {!current ? (
          loading
        ) : showLogin ? (
          login
        ) : (
          <VStack gap={4}>
            {studio?.is_demo && (
              <Banner status="info" title="누구나 볼 수 있는 데모입니다. 실제 개인정보를 입력하지 마세요." />
            )}
            <StudentScreens
              key={current.studio.code}
              studio={current.studio}
              products={current.products}
              isInstructor={current.isInstructor}
              mode={mode}
            />
          </VStack>
        )}
      </StudentFrame>
    </>
  );
}
