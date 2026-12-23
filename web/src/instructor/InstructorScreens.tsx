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
import { forgetClassDraft, Schedule } from './Schedule';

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
  visit: number;
  onStudio: (studio: DashboardStudio) => void;
  onLoggedOut: (code: string) => void;
};

export function InstructorScreens({ studio, tab, visit, onStudio, onLoggedOut }: Props) {
  const showError = useErrorToast();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [schedule, setSchedule] = useState<{ month: string; sessions: ScheduleSession[] }>(() => ({
    month: viewedMonth,
    sessions: [],
  }));
  const latestDashboard = useRef<{ seq: number; done?: Promise<void> }>({ seq: 0 });
  const latestSchedule = useRef(0);
  const shownMonth = useRef(viewedMonth);

  // 뒤의 요청에 밀린 호출도 그 요청이 끝나야 끝난다. reload를 기다린 버튼이 옛 값으로 다시 저장하면 안 된다
  const loadDashboard = useCallback(() => {
    const seq = latestDashboard.current.seq + 1;
    const request = async (): Promise<void> => {
      try {
        const data = await api<Dashboard>('/api/dashboard');
        if (seq !== latestDashboard.current.seq) return latestDashboard.current.done;
        if (data.studio.code !== readRoute().studio) return;
        setDashboard(data);
        onStudio(data.studio);
      } catch (e) {
        showError((e as Error).message);
        if (seq !== latestDashboard.current.seq) return latestDashboard.current.done;
      }
    };
    latestDashboard.current = { seq };
    return (latestDashboard.current.done = request());
  }, [onStudio, showError]);

  const loadSchedule = useCallback(async () => {
    const seq = ++latestSchedule.current;
    const month = viewedMonth;
    try {
      const { sessions } = await api<{ sessions: ScheduleSession[] }>(`/api/schedule?month=${month}`);
      if (seq !== latestSchedule.current || studio.code !== readRoute().studio) return;
      shownMonth.current = month;
      setSchedule({ month, sessions });
    } catch (e) {
      if (seq === latestSchedule.current) viewedMonth = shownMonth.current;
      showError((e as Error).message);
    }
  }, [studio.code, showError]);

  useEffect(() => {
    loadDashboard();
    if (tab === 'schedule') loadSchedule();
  }, [tab, visit, loadDashboard, loadSchedule]);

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
          forgetClassDraft();
          if (readRoute().studio !== code) return;
          navigate({ mode: 'qr' });
          onLoggedOut(code);
        })
      }
    />
  );
}
