import { Center } from '@astryxdesign/core/Center';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Spinner } from '@astryxdesign/core/Spinner';
import { lazy, Suspense, useEffect, useState } from 'react';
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

export function App() {
  const { mode, studio: code, tab } = useRoute();
  const showError = useErrorToast();
  const [loaded, setLoaded] = useState<Studio | null>(null);
  const studio = loaded?.code === code ? loaded : null;

  useEffect(() => onAuthRequired(showError), [showError]);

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
    <Suspense fallback={loading}>
      <InstructorFrame studioName={studio?.name} tab={tab}>
        {content}
      </InstructorFrame>
    </Suspense>
  ) : (
    <StudentFrame studioName={studio?.name} mode={mode}>
      {content}
    </StudentFrame>
  );
}
