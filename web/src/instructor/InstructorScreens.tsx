import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, onAuthRequired } from '../lib/api';
import { isoDate } from '../lib/format';
import { navigate, readRoute, type AdminTab } from '../lib/route';
import type { Dashboard, DashboardStudio, Roster, ScheduleSession, Studio } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { LoadBoundary } from '../shared/LoadBoundary';
import { Care } from './Care';
import { forgetClassDraft } from './ClassWizard';
import { dismissMemberToasts } from './memberToasts';
import type { Notice } from './NoticeBanner';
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

let careView = { studio: '', rosterBack: 0, notice: null as Notice | null };
const forgetCareView = () => {
  careView = { studio: '', rosterBack: 0, notice: null };
};
onAuthRequired((_, target) => {
  if (target !== careView.studio) return;
  forgetCareView();
  dismissMemberToasts();
});

const daysBefore = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() - days);
  return isoDate(d);
};

type Props = {
  studio: Studio;
  tab: AdminTab;
  visit: number;
  onTab: (tab: AdminTab) => void;
  onStudio: (studio: DashboardStudio) => void;
  onLoggedOut: (code: string) => void;
};

export function InstructorScreens({ studio, tab, visit, onTab, onStudio, onLoggedOut }: Props) {
  const showError = useErrorToast();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [schedule, setSchedule] = useState<{ month: string; sessions: ScheduleSession[] }>(() => ({
    month: viewedMonth,
    sessions: [],
  }));
  const latestDashboard = useRef<{ seq: number; done?: Promise<void> }>({ seq: 0 });
  const latestSchedule = useRef(0);
  const shownMonth = useRef(viewedMonth);
  const [roster, setRoster] = useState<Roster | null>(null);
  const latestRoster = useRef(0);
  const [notice, setNotice] = useState(() => {
    if (careView.studio !== studio.code) careView = { studio: studio.code, rosterBack: 0, notice: null };
    return careView.notice;
  });
  const shownBack = useRef(careView.rosterBack);

  const showNotice = useCallback(
    (next: Notice | null) => {
      if (careView.studio !== studio.code) return;
      careView.notice = next;
      setNotice(next);
    },
    [studio.code],
  );

  const loadRoster = useCallback(
    async (today: string) => {
      const seq = ++latestRoster.current;
      const back = careView.rosterBack;
      try {
        const data = await api<Roster>(`/api/attendance/roster?date=${daysBefore(today, back)}`);
        if (seq !== latestRoster.current || studio.code !== readRoute().studio) return;
        shownBack.current = back;
        setRoster(data);
      } catch (e) {
        if (seq === latestRoster.current) throw e;
      }
    },
    [studio.code],
  );

  // 뒤의 요청에 밀린 호출도 그 요청이 끝나야 끝난다. reload를 기다린 버튼이 옛 값으로 다시 저장하면 안 된다
  const loadDashboard = useCallback(() => {
    const seq = latestDashboard.current.seq + 1;
    const request = async (): Promise<void> => {
      try {
        const data = await api<Dashboard>('/api/dashboard');
        if (seq !== latestDashboard.current.seq) return latestDashboard.current.done;
        if (data.studio.code !== readRoute().studio) return;
        await loadRoster(data.today).catch(() => setRoster(null));
        if (seq !== latestDashboard.current.seq) return latestDashboard.current.done;
        setDashboard(data);
        setLoadFailed(false);
        onStudio(data.studio);
      } catch (e) {
        showError((e as Error).message);
        if (seq !== latestDashboard.current.seq) return latestDashboard.current.done;
        // 저장 직후였다면 옛 값이 남은 화면에서 다시 저장해 방금 저장한 값을 지우게 된다
        setDashboard(null);
        setLoadFailed(true);
      }
    };
    latestDashboard.current = { seq };
    return (latestDashboard.current.done = request());
  }, [loadRoster, onStudio, showError]);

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

  const shiftRoster = async (today: string, step: number) => {
    const next = careView.rosterBack + step;
    if (next < 0 || next > 6) return;
    careView.rosterBack = next;
    try {
      await loadRoster(today);
    } catch (e) {
      careView.rosterBack = shownBack.current;
      showError((e as Error).message);
    }
  };

  const note = dashboard && STUDIO_STATUS_NOTES[dashboard.studio.status];

  return (
    <VStack gap={4}>
      {note && <Banner status="info" title={note} />}
      {loadFailed ? (
        <EmptyState
          title="불러오지 못했어요"
          actions={
            <Button
              label="다시 시도"
              variant="primary"
              size="lg"
              onClick={() => {
                setLoadFailed(false);
                reload();
              }}
            />
          }
        />
      ) : !dashboard ? (
        <Text color="secondary" justify="center">
          불러오는 중...
        </Text>
      ) : (
        // key가 없으면 한 탭의 화면 오류가 다른 탭에도 남는다
        <LoadBoundary key={tab}>
          {tab === 'care' ? (
            <Care
              dashboard={dashboard}
              roster={roster}
              onShiftRoster={(step) => shiftRoster(dashboard.today, step)}
              notice={notice}
              onNotice={showNotice}
              reload={loadDashboard}
              onTab={onTab}
            />
          ) : tab === 'schedule' ? (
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
          forgetCareView();
          dismissMemberToasts();
          if (readRoute().studio !== code) return;
          navigate({ mode: 'qr' });
          onLoggedOut(code);
        })
      }
    />
  );
}
