import { AppShell } from '@astryxdesign/core/AppShell';
import { Banner } from '@astryxdesign/core/Banner';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Home } from './Home';
import { api, onAuthRequired } from './lib/api';
import {
  leaveFailedStudio,
  navigate,
  openLogin,
  readRoute,
  showHome,
  useLoginOpened,
  useRoute,
} from './lib/route';
import type { PendingSocial } from './lib/social';
import { RECENT_STUDIOS_KEY, recentStudios, storeSet } from './lib/storage';
import type { DashboardStudio, Product, Studio } from './lib/types';
import { useErrorToast } from './lib/useErrorToast';
import { BrandButton } from './shared/BrandButton';
import { insecureBanner } from './shared/InsecureBanner';
import { lazyScreen, LoadBoundary, loading } from './shared/LoadBoundary';
import { StudentFrame } from './student/StudentFrame';
import { StudentScreens } from './student/StudentScreens';

const InstructorApp = lazyScreen(() => import('./instructor/InstructorApp').then((m) => m.InstructorApp));
const Login = lazyScreen(() => import('./instructor/Login').then((m) => m.Login));
const CreateStudio = lazyScreen(() => import('./instructor/CreateStudio').then((m) => m.CreateStudio));

const SITE_NAME = '고요 스튜디오';
const PAGE_TITLES: Record<string, string> = { qr: '출석 체크', trial: '체험 신청', register: '수강 등록', about: '소개', pass: '내 수강권' };

export function App({ directVisit }: { directVisit: boolean }) {
  const { mode, studio: code, tab } = useRoute();
  const showError = useErrorToast();
  const [loaded, setLoaded] = useState<{ studio: Studio; products: Product[]; isInstructor: boolean } | null>(null);
  const current = loaded?.studio.code === code ? loaded : null;
  const titleName = current?.studio.name;
  const isLoading = !!code && !current;

  // 서버가 넣어 준 제목은 처음 연 화면의 것이라, 앱 안에서 화면을 옮기면 맞춰 준다
  useEffect(() => {
    if (isLoading) return;
    const page = PAGE_TITLES[mode];
    document.title = titleName && page ? `${titleName} · ${page}` : SITE_NAME;
  }, [isLoading, titleName, mode]);
  const studio = current?.studio;
  const loginOpened = useLoginOpened();
  const [creating, setCreating] = useState<{ social?: PendingSocial } | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(false);

  const setInstructor = useCallback((target: string, isInstructor: boolean) => {
    setLoaded((prev) => (prev?.studio.code === target ? { ...prev, isInstructor } : prev));
  }, []);

  // 대시보드의 studio에는 강사만 볼 값이 있어, /api/public/studio가 주는 항목만 골라 담는다
  const applyStudio = useCallback((next: DashboardStudio) => {
    const verified = next.status === 'VERIFIED';
    const shared = {
      code: next.code,
      name: next.name,
      instructor_name: next.instructor_name,
      categories: next.categories,
      verified,
      bank_info: verified ? next.bank_info : '',
      bank_name: verified ? next.bank_name : '',
      bank_account: verified ? next.bank_account : '',
      bank_holder: verified ? next.bank_holder : '',
      toss_link_enabled: !!next.toss_link_enabled,
      kakaopay_url: verified ? next.kakaopay_url : '',
      renewal_guide: next.renewal_guide,
      hold_guide: next.hold_guide,
      is_demo: next.is_demo,
      phone: next.phone_public && next.phone ? next.phone : undefined,
    };
    setLoaded((prev) => (prev?.studio.code === shared.code ? { ...prev, studio: shared } : prev));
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
        const [found, products, isInstructor] = await Promise.all([
          api<Studio>('/api/public/studio'),
          api<Product[]>('/api/public/products'),
          api<{ authenticated: boolean }>('/api/auth/me').then(
            (me) => me.authenticated,
            () => false,
          ),
        ]);
        if (stale) return;
        const { name } = found;
        storeSet(RECENT_STUDIOS_KEY, [{ code, name }, ...recentStudios().filter((r) => r.code !== code)].slice(0, 5));
        setLoaded({ studio: found, products, isInstructor });
      } catch (e) {
        if (stale) return;
        showError((e as Error).message, 'studio-load');
        leaveFailedStudio();
      }
    })();
    return () => {
      stale = true;
    };
  }, [code, showError]);

  // 다른 탭에서 로그인했을 수 있어 강사 화면에 들어올 때마다 다시 확인한다.
  // 확인 전의 로그인 화면이 한 번이라도 그려지지 않도록 layout effect를 쓴다
  useLayoutEffect(() => {
    if (mode !== 'admin' || !current || current.isInstructor) return;
    let stale = false;
    setCheckingAuth(true);
    api<{ authenticated: boolean }>('/api/auth/me')
      .then(
        (me) => me.authenticated && setInstructor(code, true),
        (e) => showError((e as Error).message),
      )
      .finally(() => !stale && setCheckingAuth(false));
    return () => {
      stale = true;
      setCheckingAuth(false);
    };
  }, [mode, code]); // current가 바뀔 때는 방금 확인한 값이라 다시 묻지 않는다

  const isDirectVisit = useRef(directVisit);
  const takeDirectVisit = useCallback(() => {
    const direct = isDirectVisit.current;
    isDirectVisit.current = false;
    return direct;
  }, []);

  const enterAsInstructor = (next: Studio) => {
    setInstructor(next.code, true);
    navigate({ studio: next.code, mode: 'admin' }, loginOpened);
  };

  // 화면이 바뀌어도 입력이 남도록 모든 분기에서 첫 자식으로 둔다
  const createWizard = creating && (
    <LoadBoundary onHome={() => setCreating(null)}>
      <CreateStudio social={creating.social} onClose={() => setCreating(null)} onCreated={enterAsInstructor} />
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
          {loginOpened ? login : (
            <Home
              takeDirectVisit={takeDirectVisit}
              onCreate={(social) => setCreating({ social })}
              onLogin={openLogin}
            />
          )}
        </StudentFrame>
      </>
    );
  }

  const adminFrame = (content: ReactNode) => (
    <AppShell mobileNav={false} variant="wash" banner={insecureBanner}>
      <Layout
        padding={4}
        header={
          <LayoutHeader hasDivider>
            <HStack>
              <BrandButton studioName={studio?.name} />
            </HStack>
          </LayoutHeader>
        }
        content={<LayoutContent>{content}</LayoutContent>}
      />
    </AppShell>
  );

  if (!loginOpened && mode === 'admin' && (!current || checkingAuth)) {
    return (
      <>
        {createWizard}
        {adminFrame(loading)}
      </>
    );
  }

  if (!loginOpened && mode === 'admin' && current?.isInstructor) {
    return (
      <>
        {createWizard}
        <LoadBoundary frame={adminFrame}>
          <InstructorApp
            studio={current.studio}
            tab={tab}
            onStudio={applyStudio}
            onLoggedOut={(target) => setInstructor(target, false)}
            onCreate={() => {
              navigate({ studio: '' });
              setCreating({});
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
      <StudentFrame
        hasStudio
        studioName={studio?.name}
        mode={showLogin ? 'admin' : mode}
        isInstructor={current?.isInstructor}
      >
        {!current ? (
          loading
        ) : showLogin ? (
          login
        ) : (
          <VStack gap={4}>
            {studio?.is_demo && (
              <Banner status="info" title="누구나 볼 수 있는 데모예요. 실제 개인정보는 입력하지 마세요." />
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
