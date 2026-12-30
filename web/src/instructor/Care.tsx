import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { dateText, isoDate, monthDay, PAY_LABELS, won } from '../lib/format';
import type { AdminTab } from '../lib/route';
import { storeGet, storeSet, studioKey } from '../lib/storage';
import type { CashReceipt, Dashboard, InstructorMember, Roster } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { CareCard } from './CareCard';
import { useClassWizard } from './ClassWizard';
import { DetailTip } from './DetailTip';
import { useKept } from './kept';
import { useMemberWizard } from './MemberWizard';
import { NoticeBanner, type Notice } from './NoticeBanner';
import { usePassModal } from './PassModal';
import { QrPoster } from './QrPoster';
import { RenewalCard } from './RenewalCard';
import { RosterCard } from './RosterCard';
import { ToneToggle } from './TemplateManager';
import { useInstructorToast } from './toasts';
import { isActiveTrial, TrialCard } from './TrialCard';
import { useAction } from './useAction';
import { useLeave, type Reload } from './useLeave';

const CARE_FOLD = 5;

function jump(id: string) {
  const target = document.getElementById(id)!;
  const isReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: isReduced ? 'auto' : 'smooth', block: 'start' });
  target.querySelector('h2')!.focus({ preventScroll: true });
}

type Props = {
  dashboard: Dashboard;
  roster: Roster | null;
  onShiftRoster: (step: number) => Promise<boolean>;
  notice: Notice | null;
  onNotice: (notice: Notice | null) => void;
  reload: Reload;
  onTab: (tab: AdminTab) => void;
};

export function Care({ dashboard, roster, onShiftRoster, notice, onNotice, reload, onTab }: Props) {
  const { studio, counts, care_list, pending_list, paused_visits, renewal_requests, cash_receipts } = dashboard;
  const [showQr, setShowQr] = useState(false);
  const [tone, setTone] = useKept('message:tone', 'soft');
  const [showAll, setShowAll] = useState(false);
  const classWizard = useClassWizard(dashboard, reload);
  const memberWizard = useMemberWizard(dashboard, reload);
  const passModal = usePassModal({ dashboard, reload, onNotice });

  const trials = dashboard.trial_bookings.filter(isActiveTrial);
  const paidPending = pending_list.filter((m) => m.register_paid_at).length;
  // 지난 날짜를 보던 명단은 오늘 명단이 화면에 온 뒤에 이동해야 제목이 「오늘 수업」으로 읽힌다
  const jumpToRoster = useRef(false);
  useEffect(() => {
    if (jumpToRoster.current && roster?.date === dashboard.today) jump('care-roster');
    jumpToRoster.current = false;
  }, [roster]);
  const openTodayRoster = async (shown: Roster) => {
    if (shown.date === dashboard.today) return jump('care-roster');
    jumpToRoster.current = true;
    const back = Math.round((Date.parse(dashboard.today) - Date.parse(shown.date)) / 86400000);
    if (!(await onShiftRoster(-back))) jumpToRoster.current = false;
  };
  const openQr = () => {
    storeSet(studioKey('goyo_qr_opened', studio.code), true);
    setShowQr(true);
  };
  const section = (id: string, title: string, cards: ReactNode, aside?: ReactNode) => (
    <VStack id={id} gap={3}>
      <HStack gap={2} justify="between" align="center" wrap="wrap">
        <Heading level={2} tabIndex={-1}>
          {title}
        </Heading>
        {aside}
      </HStack>
      {cards}
    </VStack>
  );

  return (
    <VStack gap={4}>
      <HStack gap={2} justify="between" align="center">
        <Heading level={1}>할 일</Heading>
        <Button label="출석 QR" onClick={openQr} />
      </HStack>
      <StarterChecklist
        dashboard={dashboard}
        onClass={() => classWizard.open()}
        onQr={openQr}
        onMember={() => memberWizard.open()}
        onMembers={() => onTab('members')}
      />
      {roster && <RosterCard dashboard={dashboard} roster={roster} onShift={onShiftRoster} reload={reload} />}
      {notice && <NoticeBanner notice={notice} onClose={() => onNotice(null)} />}
      <Grid columns={4} gap={2}>
        <Count value={counts.renewals || 0} label="재등록" onJump={() => jump('care-renewals')} />
        <Count value={counts.trials_pending || 0} label="체험 대기" onJump={() => jump('care-trials')} />
        <Count value={counts.overdue} label="만료 후" onJump={() => jump('care-expiry')} />
        <Count value={counts.today_checkins} label="오늘 출석" onJump={roster ? () => openTodayRoster(roster) : undefined} />
      </Grid>
      {pending_list.length > 0 && (
        <Card variant="muted">
          <HStack gap={2} justify="between" align="center">
            <VStack gap={1}>
              <DetailTip label="신규 등록 카드" lines={['회원 탭에서 승인하고 수강권을 정해 주세요.']}>
                <Text weight="bold" color="accent">{`신규 등록 카드 ${pending_list.length}건 도착`}</Text>
              </DetailTip>
              {paidPending > 0 && (
                <Text type="supporting" color="secondary">{`입금 확인 요청 ${paidPending}건`}</Text>
              )}
            </VStack>
            <StackItem>
              <Button label="회원 탭 보기" variant="primary" onClick={() => onTab('members')} />
            </StackItem>
          </HStack>
        </Card>
      )}
      {paused_visits.length > 0 &&
        section(
          'care-paused',
          '홀딩 중 방문',
          paused_visits.map((m) => <PausedCard key={m.id} dashboard={dashboard} member={m} reload={reload} />),
        )}
      {renewal_requests.length > 0 &&
        section(
          'care-renewals',
          '재등록 확인',
          renewal_requests.map((r) => (
            <RenewalCard key={r.id} dashboard={dashboard} request={r} reload={reload} onNotice={onNotice} />
          )),
        )}
      {cash_receipts.length > 0 &&
        section(
          'care-receipts',
          '현금영수증 발급',
          cash_receipts.map((c) => <ReceiptCard key={c.id} dashboard={dashboard} receipt={c} reload={reload} />),
        )}
      {trials.length > 0 &&
        section(
          'care-trials',
          '1회 체험 신청 · 진행',
          trials.map((t) => (
            <TrialCard
              key={t.id}
              dashboard={dashboard}
              trial={t}
              reload={reload}
              onNotice={onNotice}
              onConvert={() => passModal.open({ kind: 'TRIAL', trial: t })}
            />
          )),
        )}
      {section(
        'care-expiry',
        '만료 임박 · 만료 후 케어',
        care_list.length ? (
          <>
            {(showAll ? care_list : care_list.slice(0, CARE_FOLD)).map((m) => (
              <CareCard
                key={m.id}
                dashboard={dashboard}
                member={m}
                tone={tone}
                reload={reload}
                onExtend={() => passModal.open({ kind: 'EXTEND', member: m })}
              />
            ))}
            {care_list.length > CARE_FOLD && (
              <Button
                label={showAll ? '접기' : `${care_list.length - CARE_FOLD}명 더 보기`}
                aria-expanded={showAll}
                onClick={() => setShowAll(!showAll)}
              />
            )}
          </>
        ) : (
          <Card>
            <Text color="secondary" display="block" justify="center">
              오늘 챙길 만료 회원이 없어요 :)
            </Text>
          </Card>
        ),
        care_list.length > 0 && <ToneToggle tone={tone} onTone={setTone} />,
      )}
      {counts.dormant > 0 && (
        <Text type="supporting" color="secondary">
          {`휴면 회원 ${counts.dormant}명은 회원 탭에서 볼 수 있어요.`}
        </Text>
      )}
      {showQr && <QrPoster studio={studio} mode="qr" onClose={() => setShowQr(false)} />}
      {classWizard.element}
      {memberWizard.element}
      {passModal.element}
    </VStack>
  );
}

export function Count({ value, label, onJump }: { value: number; label: string; onJump?: () => void }) {
  const content = (
    <VStack gap={0} align="center">
      <Text size="lg" weight="bold" color={onJump && !value ? 'secondary' : 'primary'} hasTabularNumbers>
        {value}
      </Text>
      <Text type="supporting" color="secondary">
        {label}
      </Text>
    </VStack>
  );
  if (!onJump || !value) return <Card padding={1}>{content}</Card>;
  return (
    <ClickableCard label={`${label} ${value}, 바로 가기`} padding={1} onClick={onJump}>
      {content}
    </ClickableCard>
  );
}

type ChecklistProps = {
  dashboard: Dashboard;
  onClass: () => void;
  onQr: () => void;
  onMember: () => void;
  onMembers: () => void;
};

function StarterChecklist({ dashboard, onClass, onQr, onMember, onMembers }: ChecklistProps) {
  const { studio, classes, members } = dashboard;
  if (studio.is_demo || (classes.length && members.length)) return null;
  const steps: { label: string; done: boolean; actions: [string, () => void][] }[] = [
    { label: '수업 개설', done: classes.length > 0, actions: [['수업 개설', onClass]] },
    { label: '출석 QR 인쇄', done: !!storeGet(studioKey('goyo_qr_opened', studio.code)), actions: [['QR 열기', onQr]] },
    {
      label: '첫 회원 받기',
      done: members.length > 0,
      actions: [
        ['회원 추가', onMember],
        ['등록 링크', onMembers],
      ],
    },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <Card variant="muted">
      <VStack gap={2}>
        <Text weight="bold" color="accent">
          시작하기
        </Text>
        <Text type="supporting" color="secondary">
          세 가지만 하면 수강생이 바로 출석할 수 있어요.
        </Text>
        {steps.map((s, i) => (
          <HStack key={s.label} gap={2} justify="between" align="center" wrap="wrap">
            <HStack gap={2} align="center">
              <Token label={s.done ? '완료' : `${i + 1}단계`} color={s.done ? 'green' : 'gray'} />
              <Text>{s.label}</Text>
            </HStack>
            <HStack gap={1}>
              {s.actions.map(([text, onClick]) => (
                <Button key={text} label={text} variant={i === next ? 'primary' : 'secondary'} onClick={onClick} />
              ))}
            </HStack>
          </HStack>
        ))}
      </VStack>
    </Card>
  );
}

type PausedProps = { dashboard: Dashboard; member: InstructorMember; reload: Reload };

function PausedCard({ dashboard, member: m, reload }: PausedProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const { ref, leave } = useLeave(reload);
  const [busy, run] = useBusy(`hold:${dashboard.studio.code}:${m.id}`);
  const resume = () =>
    run(async () => {
      const done = await attempt(async () => {
        const res = await api<{ held_days?: number; pass: { end_date: string } }>(`/api/members/${m.id}`, {
          method: 'PUT',
          body: JSON.stringify({ pass_status: 'ACTIVE' }),
        });
        notify(
          res.held_days ? `쉰 ${res.held_days}일만큼 만료일이 ${dateText(res.pass.end_date)}로 늘었어요.` : '수강을 재개했어요.',
        );
      });
      await (done ? leave() : reload());
    });
  return (
    <Card ref={ref}>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <Text weight="bold">{`${m.name} (${m.phone_last4})`}</Text>
          <Token label="홀딩 중" color="gray" />
        </HStack>
        <HStack>
          <Button label={`${m.name} 홀딩 해제`} variant="primary" isLoading={busy} onClick={resume}>
            홀딩 해제
          </Button>
        </HStack>
      </VStack>
    </Card>
  );
}

type ReceiptProps = { dashboard: Dashboard; receipt: CashReceipt; reload: Reload };

function ReceiptCard({ dashboard, receipt: c, reload }: ReceiptProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const { ref, leave } = useLeave(reload);
  const [busy, run] = useBusy(`receipt:${dashboard.studio.code}:${c.id}`);
  const [confirming, setConfirming] = useState(false);
  const paidDay = c.paid_at.slice(0, 10);
  const due = new Date(`${paidDay}T00:00:00`);
  due.setDate(due.getDate() + 5);
  const dueIso = isoDate(due);
  const pay = PAY_LABELS[c.payment_method] || c.payment_method;

  return (
    <Card ref={ref} variant="muted">
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <VStack gap={1}>
            <DetailTip label={c.member_name} lines={[c.product_title, pay, `${monthDay(paidDay)} 수령`]}>
              <Text weight="bold" color="accent">
                {c.member_name}
              </Text>
            </DetailTip>
            <Text type="supporting">{`${won(c.amount)} · ${monthDay(dueIso)}까지 발급`}</Text>
          </VStack>
          {dueIso < dashboard.today && <Token label="기한 지남" color="red" />}
        </HStack>
        <HStack>
          <Button label={`${c.member_name} 발급 완료`} variant="primary" isLoading={busy} onClick={() => setConfirming(true)}>
            발급 완료
          </Button>
        </HStack>
      </VStack>
      <AlertDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="현금영수증을 발급하셨나요?"
        description={`${c.member_name} · ${c.product_title} · ${won(c.amount)} · ${pay}`}
        cancelLabel="닫기"
        actionLabel="발급 완료"
        actionVariant="primary"
        onAction={() => {
          setConfirming(false);
          run(async () => {
            await attempt(async () => {
              await api(`/api/payments/${c.id}/cash-receipt-issued`, { method: 'POST' });
              notify('현금영수증 발급을 기록했어요.');
              await leave();
            });
          });
        }}
      />
    </Card>
  );
}
