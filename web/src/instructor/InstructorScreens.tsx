import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { navigate, readRoute, type AdminTab } from '../lib/route';
import type { Dashboard, DashboardStudio, ScheduleSession, Studio } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { LoadBoundary } from '../shared/LoadBoundary';
import { Schedule } from './Schedule';

const STUDIO_STATUS_NOTES = {
  PENDING: '운영자 확인을 기다리고 있어요. 확인이 끝나면 스튜디오 검색, 수강생의 등록·체험 신청, 송금 안내가 열려요.',
  SUSPENDED: '운영자가 스튜디오 공개를 멈췄어요. 검색, 수강생의 등록·체험 신청, 송금 안내가 닫혀 있어요.',
  VERIFIED: '',
};

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

// 탭을 다시 만들거나 수강생 화면에 다녀와도 보던 달이 남는다
let viewedMonth = thisMonth();

type Props = {
  studio: Studio;
  tab: AdminTab;
  onStudio: (studio: DashboardStudio) => void;
  onLoggedOut: (code: string) => void;
};

export function InstructorScreens({ studio, tab, onStudio, onLoggedOut }: Props) {
  const showError = useErrorToast();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [schedule, setSchedule] = useState<{ month: string; sessions: ScheduleSession[] }>(() => ({
    month: viewedMonth,
    sessions: [],
  }));
  const latest = useRef(0);

  const loadDashboard = useCallback(async () => {
    const seq = ++latest.current;
    try {
      const data = await api<Dashboard>('/api/dashboard');
      if (seq !== latest.current || data.studio.code !== readRoute().studio) return;
      setDashboard(data);
      onStudio(data.studio);
    } catch (e) {
      showError((e as Error).message);
    }
  }, [onStudio, showError]);

  const loadSchedule = useCallback(async () => {
    const month = viewedMonth;
    try {
      const { sessions } = await api<{ sessions: ScheduleSession[] }>(`/api/schedule?month=${month}`);
      if (month === viewedMonth && studio.code === readRoute().studio) setSchedule({ month, sessions });
    } catch (e) {
      showError((e as Error).message);
    }
  }, [studio.code, showError]);

  useEffect(() => {
    loadDashboard();
    if (tab === 'schedule') loadSchedule();
  }, [tab, loadDashboard, loadSchedule]);

  const reload = async () => {
    await loadDashboard();
    await loadSchedule();
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = viewedMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    viewedMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    loadSchedule();
  };

  const note = dashboard && STUDIO_STATUS_NOTES[dashboard.studio.status];

  return (
    <VStack gap={4}>
      {note && <Banner status="info" title={note} />}
      {!dashboard ? (
        <Text color="secondary" justify="center">
          불러오는 중...
        </Text>
      ) : (
        // key가 없으면 한 탭의 화면 오류가 다른 탭에도 남는다
        <LoadBoundary key={tab}>
          {tab === 'schedule' ? (
            <Schedule dashboard={dashboard} schedule={schedule} onShiftMonth={shiftMonth} reload={reload} />
          ) : (
            <VStack gap={4}>
              <EmptyState title="준비 중인 화면이에요" />
              {tab === 'settings' && !studio.is_demo && <Logout code={studio.code} onLoggedOut={onLoggedOut} />}
            </VStack>
          )}
        </LoadBoundary>
      )}
    </VStack>
  );
}

function Logout({ code, onLoggedOut }: { code: string; onLoggedOut: (code: string) => void }) {
  const showError = useErrorToast();
  const [busy, run] = useBusy(`logout:${code}`);
  return (
    <Button
      label="로그아웃"
      size="lg"
      isLoading={busy}
      onClick={() =>
        run(async () => {
          try {
            await api('/api/auth/logout', { method: 'POST' });
          } catch (e) {
            showError((e as Error).message);
            return;
          }
          if (readRoute().studio !== code) return;
          navigate({ mode: 'qr' });
          onLoggedOut(code);
        })
      }
    />
  );
}
