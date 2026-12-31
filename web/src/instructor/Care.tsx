import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api } from '../lib/api';
import { dateText, isoDate, monthDay, PAY_LABELS, won } from '../lib/format';
import type { AdminTab } from '../lib/route';
import { storeGet, storeSet, studioKey } from '../lib/storage';
import type { CashReceipt, Dashboard, InstructorMember, Roster } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { CareCard } from './CareCard';
import { useClassWizard } from './ClassWizard';
import { DetailTip } from './DetailTip';
import { keep, useKept } from './kept';
import { useMemberWizard } from './MemberWizard';
import { NoticeBanner, type Notice } from './NoticeBanner';
import { usePassModal } from './PassModal';
import { QrPoster } from './QrPoster';
import { RenewalCard } from './RenewalCard';
import { RosterCard } from './RosterCard';
import { Sections, type Section } from './Sections';
import { ToneToggle } from './TemplateManager';
import { useInstructorToast } from './toasts';
import { isActiveTrial, TrialCard } from './TrialCard';
import { useAction } from './useAction';
import { useLeave, type Reload } from './useLeave';

const CARE_FOLD = 5;

type CareSection = 'today' | 'register' | 'paused' | 'renewals' | 'receipts' | 'trials' | 'expiry';

type Props = {
  dashboard: Dashboard;
  roster: Roster | null;
  onShiftRoster: (step: number) => void;
  onTodayRoster: () => void;
  notice: Notice | null;
  onNotice: (notice: Notice | null) => void;
  reload: Reload;
  onTab: (tab: AdminTab) => void;
};

export function Care({ dashboard, roster, onShiftRoster, onTodayRoster, notice, onNotice, reload, onTab }: Props) {
  const { studio, counts, care_list, pending_list, paused_visits, renewal_requests, cash_receipts } = dashboard;
  const [showQr, setShowQr] = useState(false);
  const [tone, setTone] = useKept('message:tone', 'soft');
  const [section, setSection] = useKept<CareSection>('care:section', 'today');
  const [showAll, setShowAll] = useState(false);
  const classWizard = useClassWizard(dashboard, reload);
  const memberWizard = useMemberWizard(dashboard, reload);
  const passModal = usePassModal({ dashboard, reload, onNotice });

  const trials = dashboard.trial_bookings.filter(isActiveTrial);
  const paidPending = pending_list.filter((m) => m.register_paid_at).length;
  const openQr = () => {
    storeSet(studioKey('goyo_qr_opened', studio.code), true);
    setShowQr(true);
  };
  const sections: Section<CareSection>[] = [
    {
      key: 'today',
      label: '오늘 수업',
      content: roster ? (
        <RosterCard dashboard={dashboard} roster={roster} onShift={onShiftRoster} reload={reload} />
      ) : (
        <Card>
          <HStack gap={2} justify="between" align="center">
            <Text color="secondary">명단을 불러오지 못했어요.</Text>
            <Button label="다시 시도" onClick={() => reload()} />
          </HStack>
        </Card>
      ),
    },
    {
      key: 'register',
      label: '등록',
      count: pending_list.length,
      content: (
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
      ),
    },
    {
      key: 'paused',
      label: '홀딩 방문',
      count: paused_visits.length,
      content: paused_visits.map((m) => <PausedCard key={m.id} dashboard={dashboard} member={m} reload={reload} />),
    },
    {
      key: 'renewals',
      label: '재등록',
      count: renewal_requests.length,
      content: renewal_requests.map((r) => (
        <RenewalCard key={r.id} dashboard={dashboard} request={r} reload={reload} onNotice={onNotice} />
      )),
    },
    {
      key: 'receipts',
      label: '영수증',
      count: cash_receipts.length,
      content: cash_receipts.map((c) => <ReceiptCard key={c.id} dashboard={dashboard} receipt={c} reload={reload} />),
    },
    {
      key: 'trials',
      label: '체험',
      count: trials.length,
      content: trials.map((t) => (
        <TrialCard
          key={t.id}
          dashboard={dashboard}
          trial={t}
          reload={reload}
          onNotice={onNotice}
          onConvert={() => passModal.open({ kind: 'TRIAL', trial: t })}
        />
      )),
    },
    {
      key: 'expiry',
      label: '만료',
      count: care_list.length,
      content: (
        <>
          <HStack justify="end">
            <ToneToggle tone={tone} onTone={setTone} />
          </HStack>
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
      ),
    },
  ];
  const openSection = (key: CareSection) => {
    setSection(key);
    // 지난 날짜를 보던 명단이 「오늘 수업」에 남으면 안 된다
    if (key === 'today' && roster && roster.date !== dashboard.today) onTodayRoster();
  };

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
        onFlow={() => {
          keep('help:section', 'flow');
          onTab('help');
        }}
      />
      {notice && <NoticeBanner notice={notice} onClose={() => onNotice(null)} />}
      <Sections label="할 일 구역" sections={sections} value={section} onChange={openSection} />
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

type ChecklistProps = {
  dashboard: Dashboard;
  onClass: () => void;
  onQr: () => void;
  onMember: () => void;
  onMembers: () => void;
  onFlow: () => void;
};

function StarterChecklist({ dashboard, onClass, onQr, onMember, onMembers, onFlow }: ChecklistProps) {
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
        <HStack gap={2} justify="between" align="center">
          <Text weight="bold" color="accent">
            시작하기
          </Text>
          <Button label="전체 흐름 보기" variant="ghost" onClick={onFlow} />
        </HStack>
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
