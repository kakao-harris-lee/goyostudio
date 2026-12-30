import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { StackItem } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '../lib/api';
import { dateText, monthText, PAY_LABELS, shiftedMonth, thisMonth, timeText, won } from '../lib/format';
import { readRoute, type AdminTab } from '../lib/route';
import type { AttendanceHistory, Dashboard, ItemHistory, PaySummary } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useKept } from './kept';
import { MEMBER_FILTERS } from './memberGroups';
import { PAID_KIND_LABELS, PaySummaryCard } from './PaySummaryCard';
import { useInstructorToast } from './toasts';
import { TRIAL_STATUS_COLORS } from './TrialCard';
import { useAction } from './useAction';
import { useShare } from './useShare';

const KINDS = { attendance: '출석', cancellations: '출석 취소', payments: '결제', trials: '체험', contacts: '메시지' };
type Kind = keyof typeof KINDS;

const STATUS_FILTERS = [
  ['ALL', '전체'],
  ['NORMAL', '정상'],
  ['OVERDUE_VISIT', '만료·초과'],
  ['MAKEUP_APPROVED', '보강 인정'],
] as const;

const CHECK = {
  NORMAL: ['정상', 'green'],
  EXPIRING: ['만료 임박', 'yellow'],
  OVERDUE_VISIT: ['만료·초과', 'red'],
  MAKEUP_APPROVED: ['보강 인정', 'gray'],
} as const;

const TRIAL_STATUS_LABELS = {
  REQUESTED: '신청 대기',
  CONFIRMED: '확정',
  ATTENDED: '체험 완료',
  REJECTED: '거절됨',
  EXPIRED: '자동 취소',
  CANCELLED: '수강생 취소',
  NO_SHOW: '노쇼',
  CONVERTED: '본 등록',
};
const TRIAL_PAY_LABELS = {
  UNPAID: '미입금',
  PAID_REPORTED: '입금 보고',
  CONFIRMED: '입금 확인',
  REFUND_NEEDED: '환불 필요',
  REFUNDED: '환불 완료',
};
const CASH_RECEIPT_LABELS: Record<string, string> = { NEEDED: '현금영수증 발급 필요', ISSUED: '현금영수증 발급 완료' };
const CHANNEL_LABELS: Record<string, string> = { SMS: '문자', SHARE: '카톡 등', COPY: '복사' };
// 회원에게 보낸 연락의 사유는 보낼 당시 회원 상태 코드로 저장된다
const REASON_LABELS: Record<string, string> = {
  ...Object.fromEntries(MEMBER_FILTERS),
  MESSAGE: '메시지 탭',
  GUIDE: '안내',
};

type Loaded = { pay: PaySummary } & (({ kind: 'attendance' } & AttendanceHistory) | ItemHistory);

type Props = {
  dashboard: Dashboard;
  visit: number;
  reload: () => Promise<void>;
  onTab: (tab: AdminTab) => void;
};

export function History({ dashboard, visit, reload, onTab }: Props) {
  const { showError } = useInstructorToast();
  const { code } = dashboard.studio;
  const [month, setMonth] = useKept('history:month', thisMonth());
  const [kind, setKind] = useKept<Kind>('history:kind', 'attendance');
  const [filter, setFilter] = useKept('history:filter', 'ALL');
  const [query, setQuery] = useKept('history:query', '');
  const [payOpen, setPayOpen] = useKept('history:payOpen', false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const seq = ++latest.current;
    const params = kind === 'attendance' ? `status=${filter}&q=${encodeURIComponent(query)}` : `kind=${kind}`;
    try {
      const [data, pay] = await Promise.all([
        api<AttendanceHistory | ItemHistory>(`/api/history?month=${month}&${params}`),
        api<PaySummary>(`/api/payments/summary?month=${month}`),
      ]);
      if (seq !== latest.current || code !== readRoute().studio) return;
      setLoaded({ kind: 'attendance', ...data, pay } as Loaded);
      setFailed(false);
    } catch (e) {
      if (seq !== latest.current) return;
      showError((e as Error).message);
      setLoaded(null);
      setFailed(true);
    }
  }, [code, month, kind, filter, query, showError]);
  // 보강 인정이 끝났을 때 그사이 고른 달·종류로 다시 읽는다
  const latestLoad = useRef(load);
  useEffect(() => {
    latestLoad.current = load;
    // 닫힌 화면의 재조회는 401을 받아 수강생 화면에 로그인 안내를 띄운다
    return () => {
      latestLoad.current = async () => {};
    };
  }, [load]);

  useEffect(() => {
    load();
  }, [load, visit]);

  const reloadAll = async () => {
    await reload();
    await latestLoad.current();
  };

  const shownMonth = loaded?.month ?? month;
  const shownKind = loaded?.kind ?? kind;

  return (
    <VStack gap={4}>
      <Heading level={1}>기록</Heading>
      <HStack gap={2} align="center" justify="between">
        <IconButton
          label="이전 달"
          icon={<Icon icon="chevronLeft" />}
          onClick={() => setMonth(shiftedMonth(month, -1))}
        />
        <Heading level={4} accessibilityLevel={2}>
          {`${monthText(shownMonth)} ${shownKind === 'attendance' ? '출결' : KINDS[shownKind]} 기록`}
        </Heading>
        <IconButton
          label="다음 달"
          icon={<Icon icon="chevronRight" />}
          onClick={() => setMonth(shiftedMonth(month, 1))}
        />
      </HStack>
      {loaded && (
        <PaySummaryCard
          pay={loaded.pay}
          isThisMonth={loaded.month === dashboard.today.slice(0, 7)}
          isOpen={payOpen}
          onToggle={() => setPayOpen(!payOpen)}
          onCare={() => onTab('care')}
        />
      )}
      <TabList value={kind} onChange={(value) => setKind(value as Kind)} layout="fill" size="lg" hasDivider>
        {Object.entries(KINDS).map(([value, label]) => (
          <Tab key={value} value={value} label={label} />
        ))}
      </TabList>
      {failed ? (
        <EmptyState
          title="불러오지 못했어요"
          actions={<Button label="다시 시도" variant="primary" size="lg" onClick={load} />}
        />
      ) : !loaded ? (
        <Text color="secondary" justify="center">
          불러오는 중...
        </Text>
      ) : loaded.kind === 'attendance' ? (
        <Attendance
          dashboard={dashboard}
          history={loaded}
          filter={filter}
          onFilter={setFilter}
          query={query}
          onQuery={setQuery}
          reload={reloadAll}
        />
      ) : (
        <Items
          code={code}
          today={dashboard.today}
          hasReceipts={dashboard.studio.cash_receipt_enabled}
          history={loaded}
          reload={reloadAll}
        />
      )}
    </VStack>
  );
}

type ItemsProps = {
  code: string;
  today: string;
  hasReceipts: boolean;
  history: ItemHistory;
  reload: () => Promise<void>;
};

function Items({ code, today, hasReceipts, history, reload }: ItemsProps) {
  const rows: { id?: number; name: string; when: string; detail: string; end?: ReactNode }[] =
    history.kind === 'payments'
      ? history.items.map((i) => ({
          name: i.member_name,
          when: timeText(i.paid_at),
          detail: [
            PAID_KIND_LABELS[i.kind] || i.kind,
            i.product_title,
            PAY_LABELS[i.payment_method] || i.payment_method,
            hasReceipts && CASH_RECEIPT_LABELS[i.cash_receipt_status ?? ''],
          ]
            .filter(Boolean)
            .join(' · '),
          end: (
            <Text weight="bold" hasTabularNumbers>
              {won(i.amount)}
            </Text>
          ),
        }))
      : history.kind === 'trials'
        ? history.items.map((i) => ({
            id: i.id,
            name: i.name,
            when: `${dateText(i.target_date)} ${i.start_time}`,
            detail: `${i.class_title} · ${won(i.price)} · ${TRIAL_PAY_LABELS[i.payment_status] || i.payment_status}`,
            end: <TrialEnd code={code} today={today} trial={i} reload={reload} />,
          }))
        : history.kind === 'cancellations'
          ? history.items.map((i) => ({
              name: i.member_name,
              when: `${timeText(i.cancelled_at)} 취소`,
              detail: [`${dateText(i.session_date)} 수업`, i.class_title, i.count_restored > 0 && `${i.count_restored}회 되돌림`]
                .filter(Boolean)
                .join(' · '),
            }))
          : history.items.map((i) => ({
              name: i.member_name,
              when: timeText(i.sent_at),
              detail: `${CHANNEL_LABELS[i.channel] || i.channel} · ${REASON_LABELS[i.reason] || i.reason}`,
            }));

  if (!rows.length) {
    return (
      <Card>
        <Text color="secondary" display="block" justify="center">
          {`이 달의 ${KINDS[history.kind]} 기록이 없어요.`}
        </Text>
      </Card>
    );
  }
  return (
    <Card padding={1}>
      <List hasDividers>
        {rows.map((row, i) => (
          <ListItem
            key={row.id ?? i}
            label={<RowTitle name={row.name} when={row.when} />}
            description={
              <Text type="supporting" color="secondary">
                {row.detail}
              </Text>
            }
            endContent={row.end}
          />
        ))}
      </List>
    </Card>
  );
}

type TrialEndProps = {
  code: string;
  today: string;
  trial: Extract<ItemHistory, { kind: 'trials' }>['items'][number];
  reload: () => Promise<void>;
};

function TrialEnd({ code, today, trial: t, reload }: TrialEndProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const [busy, run] = useBusy(`trial-delete:${code}:${t.id}`);
  const [confirming, setConfirming] = useState(false);
  const isOpenTrial =
    t.status === 'REQUESTED' ||
    (t.status === 'CONFIRMED' && t.target_date >= today) ||
    ['PAID_REPORTED', 'REFUND_NEEDED'].includes(t.payment_status);
  const warning = [
    '되돌릴 수 없어요. 결제 기록은 남아요.',
    t.status === 'ATTENDED' && '지우면 본 등록 전환을 할 수 없게 돼요.',
    t.status === 'CONFIRMED' &&
      '출석 처리가 안 된 신청이에요. 돌려줄 체험비가 없는지 확인해 주세요.',
    t.payment_status === 'UNPAID' && '뒤늦게 송금된 것이 없는지 확인한 뒤 지워 주세요.',
  ]
    .filter(Boolean)
    .join(' ');
  const remove = () =>
    run(async () => {
      await attempt(async () => {
        await api(`/api/trials/${t.id}`, { method: 'DELETE' });
        notify(`${t.name}님 체험 신청을 삭제했어요.`);
      });
      await reload();
    });

  return (
    <VStack gap={1} align="end">
      <Token label={TRIAL_STATUS_LABELS[t.status] || t.status} color={TRIAL_STATUS_COLORS[t.status]} />
      {!isOpenTrial && (
        <Button label={`${t.name} 체험 신청 삭제`} variant="ghost" isLoading={busy} onClick={() => setConfirming(true)}>
          삭제
        </Button>
      )}
      <AlertDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={`${t.name}님 체험 신청을 삭제할까요?`}
        description={warning}
        cancelLabel="닫기"
        actionLabel="삭제"
        onAction={() => {
          setConfirming(false);
          remove();
        }}
      />
    </VStack>
  );
}

function RowTitle({ name, when }: { name: string; when: string }) {
  return (
    <HStack gap={2} align="center" wrap="wrap">
      <Text weight="bold">{name}</Text>
      <Text type="supporting" color="secondary" hasTabularNumbers>
        {when}
      </Text>
    </HStack>
  );
}

function Count({ value, label }: { value: number; label: string }) {
  return (
    <Card padding={1}>
      <VStack gap={0} align="center">
        <Text size="lg" weight="bold" hasTabularNumbers>
          {value}
        </Text>
        <Text type="supporting" color="secondary">
          {label}
        </Text>
      </VStack>
    </Card>
  );
}

type AttendanceProps = {
  dashboard: Dashboard;
  history: AttendanceHistory;
  filter: string;
  onFilter: (filter: string) => void;
  query: string;
  onQuery: (query: string) => void;
  reload: () => Promise<void>;
};

function Attendance({ dashboard, history, filter, onFilter, query, onQuery, reload }: AttendanceProps) {
  const { copy } = useShare();
  const [draft, setDraft] = useState(query);
  const { kpi, logs, month } = history;
  const summary = `[${dashboard.studio.name} ${monthText(month)} 출결 요약]\n전체 ${kpi.total}건 / 정상 ${kpi.normal} / 만료·초과 방문 ${kpi.overdue} / 보강 인정 ${kpi.makeup}`;

  return (
    <VStack gap={3}>
      <Grid columns={4} gap={2}>
        <Count value={kpi.total} label="전체" />
        <Count value={kpi.normal} label="정상" />
        <Count value={kpi.overdue} label="만료·초과" />
        <Count value={kpi.makeup} label="보강 인정" />
      </Grid>
      <HStack gap={2} align="center">
        <StackItem size="fill">
          <TextInput
            label="출석 기록 검색"
            isLabelHidden
            placeholder="이름/뒤 4자리 검색"
            enterKeyHint="search"
            value={draft}
            onChange={setDraft}
            onEnter={() => onQuery(draft)}
            onBlur={() => onQuery(draft)}
          />
        </StackItem>
        <StackItem>
          <Button label="요약 복사" onClick={() => copy(summary, '월간 요약을 복사했어요.')} />
        </StackItem>
      </HStack>
      <HStack gap={2} wrap="wrap">
        {STATUS_FILTERS.map(([value, label]) => (
          <ToggleButton key={value} label={label} isPressed={filter === value} onPressedChange={() => onFilter(value)} />
        ))}
      </HStack>
      <Card padding={1}>
        {logs.length ? (
          <List hasDividers>
            {logs.map((log) => (
              <LogRow key={log.id} code={dashboard.studio.code} log={log} reload={reload} />
            ))}
          </List>
        ) : (
          <Text color="secondary" display="block" justify="center">
            해당 조건의 출석 기록이 없어요.
          </Text>
        )}
      </Card>
    </VStack>
  );
}

type LogProps = { code: string; log: AttendanceHistory['logs'][number]; reload: () => Promise<void> };

function LogRow({ code, log, reload }: LogProps) {
  const { notify, showError } = useInstructorToast();
  const [busy, run] = useBusy(`makeup:${code}:${log.id}`);
  const [label, color] = CHECK[log.check_status];
  const approve = () =>
    run(async () => {
      try {
        await api(`/api/attendance/${log.id}/makeup`, { method: 'POST' });
        notify('보강으로 인정했어요.');
        await reload();
      } catch (e) {
        showError((e as Error).message);
        if (e instanceof ApiError && e.status === 409) await reload();
      }
    });

  return (
    <ListItem
      label={<RowTitle name={log.member_name} when={timeText(log.checked_at)} />}
      description={
        log.note ? (
          <Text type="supporting" color="secondary">
            {log.note}
          </Text>
        ) : undefined
      }
      endContent={
        <VStack gap={1} align="end">
          <Token label={label} color={color} />
          {log.check_status === 'OVERDUE_VISIT' && (
            <Button label={`${log.member_name} 보강 인정`} isLoading={busy} onClick={approve}>
              보강 인정
            </Button>
          )}
        </VStack>
      }
    />
  );
}
