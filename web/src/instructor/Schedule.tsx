import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState, type ComponentProps } from 'react';
import { api } from '../lib/api';
import { wdText, WEEKDAYS, won } from '../lib/format';
import { navigate } from '../lib/route';
import { renderTpl, studioLink } from '../lib/templates';
import type { ClassRow, Dashboard, ScheduleSession } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { classFlow } from './classFlow';
import { patched, startProgress, type Progress, type ProgressChange } from './flow';
import { QrPoster } from './QrPoster';
import { useShare } from './useShare';
import { Wizard } from './Wizard';

type IsoDate = ComponentProps<typeof DateInput>['value'];

type Props = {
  dashboard: Dashboard;
  schedule: { month: string; sessions: ScheduleSession[] };
  onShiftMonth: (delta: number) => void;
  reload: () => Promise<void>;
};

type Open = { classId?: number; progress: Progress };

// 새 수업 위자드는 닫거나 다른 화면에 다녀와도 입력하던 단계가 남아야 한다
let kept: { studio: string; progress: Progress } | null = null;

export const forgetClassDraft = () => {
  kept = null;
};

const csv = (value: string) => value.split(',').filter(Boolean);
const addDate = (list: string, date: string) => [...new Set([...csv(list), date])].sort().join(',');
const removeDate = (list: string, date: string) => csv(list).filter((d) => d !== date).join(',');

const oneOffText = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS[d.getDay() || 7]}) 하루만`;
};

function useTrialNotice(dashboard: Dashboard) {
  const toast = useToast();
  return (date: string, done: string, classId?: number) => {
    const trials = dashboard.trial_bookings.filter(
      (t) =>
        (classId === undefined || t.class_id === classId) &&
        t.target_date === date &&
        ['REQUESTED', 'CONFIRMED'].includes(t.status),
    ).length;
    toast({ body: trials ? `그날 체험 신청 ${trials}건이 있어요. 할 일 탭에서 안내해 주세요.` : done });
  };
}

export function Schedule({ dashboard, schedule, onShiftMonth, reload }: Props) {
  const toast = useToast();
  const isWide = useMediaQuery('(min-width: 768px)');
  const { studio, today } = dashboard;
  const [wizard, setWizard] = useState<Open | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [showPast, setShowPast] = useState(false);

  const saved = async (message: string) => {
    toast({ body: message });
    await reload();
  };
  const editing = dashboard.classes.find((c) => c.id === wizard?.classId);
  // 수정하던 수업이 그사이 삭제되면 "수업 추가"로 바뀌지 않게 닫는다
  const flow = wizard && (wizard.classId === undefined || editing) ? classFlow(editing, saved) : null;

  const open = (classId?: number) => {
    const resumed = classId === undefined && kept?.studio === studio.code ? kept.progress : null;
    const target = dashboard.classes.find((c) => c.id === classId);
    const progress = resumed ?? startProgress(classFlow(target, saved));
    // 닫지 않고 화면이 내려가도(401, 뒤로 가기) 남도록 열 때부터 담아 둔다
    kept = classId === undefined ? { studio: studio.code, progress } : null;
    setWizard({ classId, progress });
  };
  const change: ProgressChange = (id, patch) => {
    if (kept?.progress.id === id) kept = { ...kept, progress: patched(kept.progress, patch) };
    setWizard((prev) => (prev?.progress.id === id ? { ...prev, progress: patched(prev.progress, patch) } : prev));
  };
  const done = (id: number) => {
    if (kept?.progress.id === id) kept = null;
    setWizard((prev) => (prev?.progress.id === id ? null : prev));
  };

  const isPast = (c: ClassRow) => !!c.one_off_date && c.one_off_date < today;
  const classes = dashboard.classes.filter((c) => !isPast(c));
  const past = dashboard.classes.filter(isPast);
  const columns = isWide ? 2 : 1;
  const card = (c: ClassRow) => (
    <ClassCard key={c.id} dashboard={dashboard} row={c} reload={reload} onEdit={() => open(c.id)} />
  );

  return (
    <VStack gap={4}>
      <Heading level={1}>시간표</Heading>
      <Grid columns={columns} gap={3} align="start">
        <TrialShare studio={studio} onQr={() => setShowQr(true)} />
        <StudioClosed dashboard={dashboard} reload={reload} />
      </Grid>
      <Button label="＋ 수업 개설" variant="primary" size="lg" onClick={() => open()} />
      <Heading level={2}>{`개설된 수업 (${classes.length}개)`}</Heading>
      <Grid columns={columns} gap={3} align="start">
        {classes.map(card)}
      </Grid>
      {/* Collapsible은 공용 motion 코드를 첫 묶음으로 끌어올려 출석 화면이 받는 JS가 늘어난다 */}
      {past.length > 0 && (
        <VStack gap={3}>
          <Button
            label={`지난 하루 수업 ${past.length}개`}
            variant="ghost"
            aria-expanded={showPast}
            onClick={() => setShowPast(!showPast)}
          />
          {showPast && past.map(card)}
        </VStack>
      )}
      <Card>
        <VStack gap={2}>
          <HStack gap={2} align="center" justify="between">
            <IconButton label="이전 달" icon={<Icon icon="chevronLeft" />} onClick={() => onShiftMonth(-1)} />
            <Heading level={2}>{`${schedule.month} 월간 수업 미리보기`}</Heading>
            <IconButton label="다음 달" icon={<Icon icon="chevronRight" />} onClick={() => onShiftMonth(1)} />
          </HStack>
          <Text type="supporting" color="secondary">
            {`총 ${schedule.sessions.length}개 수업 슬롯 (상위 18건 표시)`}
          </Text>
          {schedule.sessions.length === 0 ? (
            <Text color="secondary">해당 월 수업이 없어요.</Text>
          ) : (
            <List hasDividers density="compact">
              {schedule.sessions.slice(0, 18).map((s) => (
                <ListItem
                  key={`${s.date}-${s.class_id}`}
                  label={`${s.date.slice(5)}(${WEEKDAYS[s.weekday]}) ${s.start_time} ${s.title}`}
                  endContent={<Token label={`${s.booked}/${s.capacity}`} color={s.remaining > 0 ? 'green' : 'red'} />}
                />
              ))}
            </List>
          )}
        </VStack>
      </Card>
      {showQr && <QrPoster studio={studio} mode="trial" onClose={() => setShowQr(false)} />}
      {wizard && flow && (
        <Wizard
          flow={flow}
          progress={wizard.progress}
          busyKey={`flow:${studio.code}:${flow.key}`}
          onChange={change}
          onDone={done}
          onClose={() => setWizard(null)}
        />
      )}
    </VStack>
  );
}

function TrialShare({ studio, onQr }: { studio: Dashboard['studio']; onQr: () => void }) {
  const { send, copy } = useShare();
  const message = `[${studio.name}] 1회 체험 수업 신청 링크입니다 :)\n${studioLink('trial', studio.code)}`;
  return (
    <Card variant="muted">
      <VStack gap={2}>
        <Text weight="bold">1회 체험 신청 링크 공유</Text>
        <Text type="supporting" color="secondary">
          인스타 프로필·네이버 플레이스·카톡에 그대로 걸어 두세요.
        </Text>
        <HStack gap={2} wrap="wrap">
          <Button label="공유" onClick={() => send('SHARE', message)} />
          <Button label="문자" onClick={() => send('SMS', message)} />
          <Button label="링크 복사" onClick={() => copy(message, '체험 링크를 복사했어요.')} />
          <Button label="QR" onClick={onQr} />
          <Button label="미리보기" variant="ghost" onClick={() => navigate({ mode: 'trial' })} />
        </HStack>
      </VStack>
    </Card>
  );
}

type DateAdderProps = { label: string; button: string; busy: boolean; onAdd: (date: string) => Promise<boolean> };

function DateAdder({ label, button, busy, onAdd }: DateAdderProps) {
  const [date, setDate] = useState<IsoDate>();
  return (
    <HStack gap={2} align="center">
      <StackItem size="fill">
        <DateInput label={label} isLabelHidden value={date} onChange={setDate} />
      </StackItem>
      <Button
        label={button}
        isLoading={busy}
        onClick={async () => {
          if (date && (await onAdd(date))) setDate((now) => (now === date ? undefined : now));
        }}
      />
    </HStack>
  );
}

function DateChips({ dates, busy, onRemove }: { dates: string[]; busy: boolean; onRemove: (date: string) => void }) {
  if (!dates.length) return null;
  return (
    <HStack gap={2} wrap="wrap">
      {dates.map((date) => (
        <Button key={date} label={`${date} ✕`} isDisabled={busy} onClick={() => onRemove(date)} />
      ))}
    </HStack>
  );
}

function useAction() {
  const showError = useErrorToast();
  return async (task: () => Promise<void>) => {
    try {
      await task();
      return true;
    } catch (e) {
      showError((e as Error).message);
      return false;
    }
  };
}

function StudioClosed({ dashboard, reload }: { dashboard: Dashboard; reload: () => Promise<void> }) {
  const { studio } = dashboard;
  const [busy, run] = useBusy(`studio-closed:${studio.code}`);
  const attempt = useAction();
  const notify = useTrialNotice(dashboard);

  const save = async (closed_dates: string, after?: () => void) => {
    let ok = false;
    await run(async () => {
      ok = await attempt(async () => {
        await api('/api/studio', { method: 'POST', body: JSON.stringify({ closed_dates }) });
        await reload();
        after?.();
      });
    });
    return ok;
  };

  return (
    <Card>
      <VStack gap={2}>
        <Text weight="bold">스튜디오 휴무일</Text>
        <Text type="supporting" color="secondary">
          이 날은 모든 수업이 쉬어요.
        </Text>
        <DateAdder
          label="휴무일"
          button="휴무 추가"
          busy={busy}
          onAdd={(date) =>
            save(addDate(studio.closed_dates, date), () => notify(date, `${date} 휴무일이 추가됐어요.`))
          }
        />
        <DateChips
          dates={csv(studio.closed_dates)}
          busy={busy}
          onRemove={(date) => save(removeDate(studio.closed_dates, date))}
        />
      </VStack>
    </Card>
  );
}

type CardProps = { dashboard: Dashboard; row: ClassRow; reload: () => Promise<void>; onEdit: () => void };

function ClassCard({ dashboard, row: c, reload, onEdit }: CardProps) {
  const key = `${dashboard.studio.code}:${c.id}`;
  const attempt = useAction();
  const notify = useTrialNotice(dashboard);
  const { copy } = useShare();
  const [trialBusy, runTrial] = useBusy(`class-trial:${key}`);
  const [activeBusy, runActive] = useBusy(`class-active:${key}`);
  const [closedBusy, runClosed] = useBusy(`class-closed:${key}`);
  const [deleteBusy, runDelete] = useBusy(`class-delete:${key}`);
  const [confirming, setConfirming] = useState(false);
  const closed = csv(c.closed_dates);

  const change = async (method: 'PUT' | 'DELETE', body?: object) => {
    await api(`/api/classes/${c.id}`, { method, body: body && JSON.stringify(body) });
  };
  const toggle = (run: typeof runTrial, body: object) =>
    run(async () => {
      await attempt(async () => {
        await change('PUT', body);
        await reload();
      });
    });
  const saveClosed = async (closed_dates: string, after?: () => void) => {
    let ok = false;
    await runClosed(async () => {
      ok = await attempt(async () => {
        await change('PUT', { closed_dates });
        after?.();
        await reload();
      });
    });
    return ok;
  };

  const closedNotice = () =>
    copy(
      renderTpl(dashboard, 'CLASS_CLOSED', 'soft', {
        target_date: closed.at(-1) ?? dashboard.today,
        class_title: c.title,
      }),
      '휴강 공지 문구를 복사했어요.',
    );

  return (
    <Card>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <VStack gap={1}>
            <Text weight="bold">{`${c.start_time} ${c.title}`}</Text>
            <Text type="supporting" color="secondary">
              {`${c.one_off_date ? oneOffText(c.one_off_date) : wdText(c.weekdays)} · ${c.duration_min}분${c.allow_trial ? ` · 체험 자리 ${c.capacity}명 · 체험비 ${won(c.trial_price)}` : ''}`}
            </Text>
          </VStack>
          <Token label={c.is_active ? '운영 중' : '중지'} color={c.is_active ? 'green' : 'gray'} />
        </HStack>
        <HStack gap={2} wrap="wrap">
          <Button
            label={`체험 ${c.allow_trial ? 'ON' : 'OFF'}`}
            isLoading={trialBusy}
            onClick={() => toggle(runTrial, { allow_trial: !c.allow_trial })}
          />
          <Button
            label={c.is_active ? '휴지' : '재개'}
            isLoading={activeBusy}
            onClick={() => toggle(runActive, { is_active: !c.is_active })}
          />
          <Button label="휴강 문구" variant="ghost" onClick={closedNotice} />
          <Button label="수정" variant="ghost" onClick={onEdit} />
          <Button label="삭제" variant="ghost" isLoading={deleteBusy} onClick={() => setConfirming(true)} />
        </HStack>
        {!c.one_off_date && (
          <VStack gap={2}>
            <DateAdder
              label={`${c.title} 휴강일`}
              button="휴강 추가"
              busy={closedBusy}
              onAdd={(date) =>
                saveClosed(addDate(c.closed_dates, date), () => notify(date, `${date} 휴강일이 추가됐어요.`, c.id))
              }
            />
            <DateChips
              dates={closed}
              busy={closedBusy}
              onRemove={(date) => saveClosed(removeDate(c.closed_dates, date))}
            />
          </VStack>
        )}
      </VStack>
      <AlertDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="이 수업을 삭제할까요?"
        description={`${c.start_time} ${c.title}`}
        cancelLabel="취소"
        actionLabel="삭제"
        onAction={() => {
          setConfirming(false);
          runDelete(async () => {
            await attempt(async () => {
              await change('DELETE');
              await reload();
            });
          });
        }}
      />
    </Card>
  );
}
