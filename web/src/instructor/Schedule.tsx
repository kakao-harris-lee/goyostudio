import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Spinner } from '@astryxdesign/core/Spinner';
import { StackItem } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { api } from '../lib/api';
import { dateText, monthDay, monthText, wdText, WEEKDAYS, won } from '../lib/format';
import { navigate } from '../lib/route';
import { renderTpl, studioLink } from '../lib/templates';
import type { ClassRow, ClosureNotice, Dashboard, ScheduleSession } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useClassWizard } from './ClassWizard';
import { DetailTip } from './DetailTip';
import { useKept } from './kept';
import { QrPoster } from './QrPoster';
import { Sections } from './Sections';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { useShare } from './useShare';

type IsoDate = ComponentProps<typeof DateInput>['value'];

type Props = {
  dashboard: Dashboard;
  schedule: { month: string; sessions?: ScheduleSession[]; failed?: boolean };
  onShiftMonth: (delta: number) => void;
  reload: () => Promise<void>;
  onNotify: (notice: ClosureNotice) => void;
};

type ClosurePreview = {
  date: string;
  already_closed: boolean;
  classes: { title: string; start_time: string }[];
  targets: { id: number; name: string }[];
  extended_count: number;
};

const csv = (value: string) => value.split(',').filter(Boolean);
const addDate = (list: string, date: string) => [...new Set([...csv(list), date])].sort().join(',');
const removeDate = (list: string, date: string) => csv(list).filter((d) => d !== date).join(',');

const oneOffText = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS[d.getDay() || 7]}) 하루만`;
};

const openTrials = (dashboard: Dashboard, date: string, classId?: number) =>
  dashboard.trial_bookings.filter(
    (t) =>
      (classId === undefined || t.class_id === classId) &&
      t.target_date === date &&
      ['REQUESTED', 'CONFIRMED'].includes(t.status),
  ).length;

const trialNoticeText = (trials: number) => `그날 체험 신청 ${trials}건이 있어요. 할 일 탭에서 안내해 주세요.`;

function useTrialNotice(dashboard: Dashboard) {
  const { notify } = useInstructorToast();
  return (date: string, done: string, classId?: number) => {
    const trials = openTrials(dashboard, date, classId);
    notify(trials ? trialNoticeText(trials) : done);
  };
}

export function Schedule({ dashboard, schedule, onShiftMonth, reload, onNotify }: Props) {
  const isWide = useMediaQuery('(min-width: 768px)');
  const { studio, today } = dashboard;
  const classWizard = useClassWizard(dashboard, reload);
  const [showQr, setShowQr] = useState(false);
  const [section, setSection] = useKept('schedule:section', 'classes');
  const [showPast, setShowPast] = useState(false);

  const isPast = (c: ClassRow) => !!c.one_off_date && c.one_off_date < today;
  const classes = dashboard.classes.filter((c) => !isPast(c));
  const past = dashboard.classes.filter(isPast);
  const columns = isWide ? 2 : 1;
  const card = (c: ClassRow) => (
    <ClassCard key={c.id} dashboard={dashboard} row={c} reload={reload} onEdit={() => classWizard.open(c.id)} />
  );

  return (
    <VStack gap={4}>
      <Heading level={1}>시간표</Heading>
      <Sections
        label="시간표 구역"
        value={section}
        onChange={setSection}
        sections={[
          {
            key: 'classes',
            label: `수업 ${classes.length}`,
            content: (
              <>
                <Button label="＋ 수업 개설" variant="primary" size="lg" onClick={() => classWizard.open()} />
                <Grid columns={columns} gap={3} align="start" data-reveal>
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
              </>
            ),
          },
          {
            key: 'month',
            label: '월별 일정',
            content: (
              <Card>
                <VStack gap={2}>
                  <HStack gap={2} align="center" justify="between">
                    <IconButton label="이전 달" icon={<Icon icon="chevronLeft" />} onClick={() => onShiftMonth(-1)} />
                    <Heading level={4} accessibilityLevel={2}>
                      {`${monthText(schedule.month)} 수업 미리보기`}
                    </Heading>
                    <IconButton label="다음 달" icon={<Icon icon="chevronRight" />} onClick={() => onShiftMonth(1)} />
                  </HStack>
                  {!schedule.sessions ? (
                    <Text color="secondary">{schedule.failed ? '불러오지 못했어요.' : '불러오는 중...'}</Text>
                  ) : schedule.sessions.length === 0 ? (
                    <Text color="secondary">이 달에는 수업이 없어요.</Text>
                  ) : (
                    <List
                      hasDividers
                      density="compact"
                      header={
                        <Text type="supporting" color="secondary">
                          {schedule.sessions.length > 18
                            ? `이 달 수업 ${schedule.sessions.length}번 중 앞의 18번을 보여 드려요`
                            : `이 달 수업 ${schedule.sessions.length}번`}
                        </Text>
                      }>
                      {schedule.sessions.slice(0, 18).map((s) => (
                        <ListItem
                          key={`${s.date}-${s.class_id}`}
                          label={`${monthDay(s.date)}(${WEEKDAYS[s.weekday]}) ${s.start_time} ${s.title}`}
                          endContent={<Token label={`${s.booked}/${s.capacity}`} color={s.remaining > 0 ? 'green' : 'red'} />}
                        />
                      ))}
                    </List>
                  )}
                </VStack>
              </Card>
            ),
          },
          { key: 'closed', label: '휴무일', content: <StudioClosed dashboard={dashboard} reload={reload} onNotify={onNotify} /> },
          { key: 'trial', label: '체험 링크', content: <TrialShare studio={studio} onQr={() => setShowQr(true)} /> },
        ]}
      />
      {showQr && <QrPoster studio={studio} mode="trial" onClose={() => setShowQr(false)} />}
      {classWizard.element}
    </VStack>
  );
}

function TrialShare({ studio, onQr }: { studio: Dashboard['studio']; onQr: () => void }) {
  const { send, copy } = useShare();
  const message = `[${studio.name}] 1회 체험 수업 신청 링크입니다 :)\n${studioLink('trial', studio.code)}`;
  return (
    <Card variant="muted">
      <VStack gap={2}>
        <DetailTip label="1회 체험 신청 링크 공유" lines={['인스타 프로필·네이버 플레이스·카톡에 그대로 걸어 두세요.']}>
          <Text weight="bold">1회 체험 신청 링크 공유</Text>
        </DetailTip>
        <HStack gap={2} wrap="wrap">
          <Button label="공유" onClick={() => send('SHARE', message)} />
          <Button label="문자" onClick={() => send('SMS', message)} />
          <Button label="링크 복사" onClick={() => copy(message, '체험 링크를 복사했어요.')} />
          <Button label="QR 보기" onClick={onQr} />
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
      <StackItem>
        <Button
          label={button}
          isLoading={busy}
          onClick={async () => {
            if (date && (await onAdd(date))) setDate((now) => (now === date ? undefined : now));
          }}
        />
      </StackItem>
    </HStack>
  );
}

function DateChips({ dates, busy, onRemove }: { dates: string[]; busy: boolean; onRemove: (date: string) => void }) {
  if (!dates.length) return null;
  return (
    <HStack gap={2} wrap="wrap">
      {dates.map((date) => (
        <Button
          key={date}
          label={`${dateText(date)} 삭제`}
          endContent={<Icon icon="close" size="sm" />}
          isDisabled={busy}
          onClick={() => onRemove(date)}>
          {dateText(date)}
        </Button>
      ))}
    </HStack>
  );
}

function ClosureDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={520}>
      <Layout
        padding={4}
        header={<DialogHeader title={title} onOpenChange={onClose} />}
        content={
          <LayoutContent>
            <VStack gap={4}>{children}</VStack>
          </LayoutContent>
        }
      />
    </Dialog>
  );
}

type ClosedProps = { dashboard: Dashboard; reload: () => Promise<void>; onNotify: (notice: ClosureNotice) => void };

function StudioClosed({ dashboard, reload, onNotify }: ClosedProps) {
  const { studio, today } = dashboard;
  const [busy, run] = useBusy(`studio-closed:${studio.code}`);
  const attempt = useAction();
  const { notify } = useInstructorToast();
  const [date, setDate] = useState<IsoDate>(today as IsoDate);
  const [preview, setPreview] = useState<ClosurePreview>();
  const [extend, setExtend] = useState(true);
  const [done, setDone] = useState<{ date: string; ids: number[]; trials: number }>();
  const [removing, setRemoving] = useState<string>();
  const dates = csv(studio.closed_dates);
  const willExtend = !!preview && extend && preview.targets.length > 0;

  const open = () =>
    run(async () => {
      await attempt(async () => {
        const next = await api<ClosurePreview>(`/api/studio/closures/preview?date=${date}`);
        setExtend(true);
        setPreview(next);
      });
    });

  const add = (target: ClosurePreview) =>
    run(async () => {
      await attempt(async () => {
        const res = await api<{ extended: { id: number }[] }>('/api/studio/closures', {
          method: 'POST',
          body: JSON.stringify({ date: target.date, extend: willExtend }),
        });
        await reload();
        setPreview(undefined);
        const trials = openTrials(dashboard, target.date);
        if (res.extended.length) setDone({ date: target.date, ids: res.extended.map((m) => m.id), trials });
        else notify(trials ? trialNoticeText(trials) : `${dateText(target.date)} 휴무일을 추가했어요.`);
      });
    });

  const remove = (target: string, revert: boolean) =>
    run(async () => {
      await attempt(async () => {
        const res = await api<{ reverted: number; skipped: string[] }>(
          `/api/studio/closures/${target}${revert ? '?revert=1' : ''}`,
          { method: 'DELETE' },
        );
        await reload();
        setRemoving(undefined);
        if (!revert) return;
        const kept = res.skipped.length ? ` ${res.skipped.join(', ')}님은 그 뒤 만료일이 바뀌어 그대로 뒀어요.` : '';
        notify(`${res.reverted}명의 만료일을 되돌렸어요.${kept}`);
      });
    });

  return (
    <Card>
      <VStack gap={2}>
        <DetailTip
          label="스튜디오 휴무일"
          lines={['이 날은 모든 수업이 쉬어요.', '휴무를 넣을 때 수강생의 만료일을 하루 늘릴 수 있어요.']}>
          <Text weight="bold">스튜디오 휴무일</Text>
        </DetailTip>
        <HStack gap={2} align="center">
          <StackItem size="fill">
            <DateInput label="휴무일" isLabelHidden value={date} onChange={setDate} />
          </StackItem>
          <StackItem>
            <Button label="휴무 추가" isLoading={busy && !preview && !removing} isDisabled={!date} onClick={open} />
          </StackItem>
        </HStack>
        {dates.length > 0 && (
          <List hasDividers density="compact">
            {dates.map((d) => {
              const count = dashboard.closure_extensions[d] ?? 0;
              return (
                <ListItem
                  key={d}
                  label={dateText(d)}
                  description={count ? `${count}명 만료일 하루 연장` : undefined}
                  endContent={
                    <Button
                      label={`${dateText(d)} 삭제`}
                      size="sm"
                      variant="ghost"
                      isDisabled={busy}
                      onClick={() => (count ? setRemoving(d) : remove(d, false))}>
                      삭제
                    </Button>
                  }
                />
              );
            })}
          </List>
        )}
      </VStack>
      {preview && (
        <ClosureDialog title={`${dateText(preview.date)} 휴무`} onClose={() => setPreview(undefined)}>
          <Text>
            {preview.classes.length
              ? `쉬는 수업: ${preview.classes.map((c) => `${c.start_time} ${c.title}`).join(', ')}`
              : '이 날은 원래 수업이 없어요.'}
          </Text>
          {preview.already_closed && <Text color="secondary">이미 휴무일로 넣은 날이에요.</Text>}
          {preview.targets.length > 0 ? (
            <VStack gap={1}>
              <Switch
                label="만료일 하루 늘리기"
                description={`그날 수강권이 유효한 ${preview.targets.length}명의 만료일이 하루 늘어요.`}
                value={extend}
                onChange={setExtend}
              />
              <Text type="supporting" color="secondary">
                {preview.targets.map((m) => m.name).join(', ')}
              </Text>
            </VStack>
          ) : (
            <Text type="supporting" color="secondary">
              {preview.extended_count
                ? `이미 ${preview.extended_count}명의 만료일을 늘린 날이에요.`
                : '만료일을 늘릴 수강생이 없어요.'}
            </Text>
          )}
          <Button
            label={preview.already_closed ? '만료일 늘리기' : '휴무 추가'}
            variant="primary"
            size="lg"
            isLoading={busy}
            isDisabled={preview.already_closed && !willExtend}
            onClick={() => add(preview)}
          />
        </ClosureDialog>
      )}
      {done && (
        <ClosureDialog title={`${dateText(done.date)} 휴무일을 저장했어요`} onClose={() => setDone(undefined)}>
          <Text>{`${done.ids.length}명의 만료일을 하루 늘렸어요.`}</Text>
          {done.trials > 0 && <Text color="secondary">{trialNoticeText(done.trials)}</Text>}
          <Button
            label="안내 문자 보내기"
            variant="primary"
            size="lg"
            onClick={() => onNotify({ ids: done.ids, code: 'CLASS_CLOSED_EXTENDED', date: done.date })}
          />
        </ClosureDialog>
      )}
      {removing && (
        <ClosureDialog title={`${dateText(removing)} 휴무일 삭제`} onClose={() => setRemoving(undefined)}>
          <Text>{`이 날 ${dashboard.closure_extensions[removing] ?? 0}명의 만료일을 하루 늘렸어요. 늘린 만료일도 되돌릴까요?`}</Text>
          <Button
            label="삭제하고 만료일 되돌리기"
            variant="primary"
            size="lg"
            isLoading={busy}
            onClick={() => remove(removing, true)}
          />
          <Button label="휴무일만 삭제" size="lg" isDisabled={busy} onClick={() => remove(removing, false)} />
        </ClosureDialog>
      )}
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
            <DetailTip
              label={`${c.start_time} ${c.title}`}
              lines={[
                `${c.duration_min}분`,
                !!c.allow_trial && `체험 자리 ${c.capacity}명`,
                !!c.allow_trial && `체험비 ${won(c.trial_price)}`,
              ]}>
              <Text weight="bold">{`${c.start_time} ${c.title}`}</Text>
            </DetailTip>
            <Text type="supporting" color="secondary">
              {c.one_off_date ? oneOffText(c.one_off_date) : wdText(c.weekdays)}
            </Text>
          </VStack>
          {!c.is_active && <Token label="중지" color="gray" />}
        </HStack>
        <HStack gap={2} wrap="wrap">
          <Button
            label={c.allow_trial ? '체험 끄기' : '체험 켜기'}
            isLoading={trialBusy}
            onClick={() => toggle(runTrial, { allow_trial: !c.allow_trial })}
          />
          <Button label="공지 복사" variant="ghost" onClick={closedNotice} />
          <MoreMenu
            label={`${c.start_time} ${c.title} 더보기`}
            isDisabled={activeBusy || deleteBusy}
            icon={activeBusy || deleteBusy ? <Spinner size="sm" /> : undefined}
            items={[
              { label: '수정', onClick: onEdit },
              { label: c.is_active ? '중지' : '재개', onClick: () => toggle(runActive, { is_active: !c.is_active }) },
              { label: '삭제', onClick: () => setConfirming(true) },
            ]}
          />
        </HStack>
        {!c.one_off_date && (
          <VStack gap={2}>
            <DateAdder
              label={`${c.title} 휴강일`}
              button="휴강 추가"
              busy={closedBusy}
              onAdd={(date) =>
                saveClosed(addDate(c.closed_dates, date), () => notify(date, `${dateText(date)} 휴강일을 추가했어요.`, c.id))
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
        cancelLabel="닫기"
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
