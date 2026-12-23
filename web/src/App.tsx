import { AppShell } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, onAuthRequired } from './lib/api';
import { showHome, useRoute } from './lib/route';
import { LAST_STUDIO_KEY, RECENT_STUDIOS_KEY, recentStudios, storeSet } from './lib/storage';
import { useErrorToast } from './lib/useErrorToast';
import { Home } from './student/Home';
import { StudentFrame } from './student/StudentFrame';

type Studio = { code: string; name: string };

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
  const [loaded, setLoaded] = useState<Studio | null>(null);
  const studio = loaded?.code === code ? loaded : null;

  useEffect(() => onAuthRequired((message) => showError(message, 'auth-required')), [showError]);

  useEffect(() => {
    if (!code) return;
    let stale = false;
    api<Studio>('/api/public/studio').then(
      (found) => {
        if (stale) return;
        const { name } = found;
        storeSet(LAST_STUDIO_KEY, code);
        storeSet(RECENT_STUDIOS_KEY, [{ code, name }, ...recentStudios().filter((r) => r.code !== code)].slice(0, 5));
        setLoaded(found);
      },
      (e: Error) => {
        if (stale) return;
        showError(e.message);
        showHome(e instanceof ApiError && e.status === 404, true);
      },
    );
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

  const content = studio ? <EmptyState title="준비 중인 화면이에요" /> : loading;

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
