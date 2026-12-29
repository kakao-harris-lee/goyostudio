import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { dateText, fmtPhone, won } from '../lib/format';
import { readRoute } from '../lib/route';
import { renderTpl } from '../lib/templates';
import type { Dashboard, DashboardTrial } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { DetailTip } from './DetailTip';
import type { Notice } from './NoticeBanner';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { useShare } from './useShare';

const STATUS_LABELS = {
  REQUESTED: '신청 대기',
  CONFIRMED: '확정',
  ATTENDED: '체험 완료',
  REJECTED: '거절됨',
  EXPIRED: '자동 취소',
  CANCELLED: '수강생 취소',
  NO_SHOW: '노쇼',
  CONVERTED: '본 등록',
};
export const TRIAL_STATUS_COLORS = {
  REQUESTED: 'yellow',
  CONFIRMED: 'blue',
  ATTENDED: 'green',
  CONVERTED: 'green',
  REJECTED: 'red',
  NO_SHOW: 'red',
  EXPIRED: 'gray',
  CANCELLED: 'gray',
} as const;
const PAY_TOKENS = {
  PAID_REPORTED: ['입금 보고', 'yellow'],
  CONFIRMED: ['입금 확인', 'green'],
  REFUND_NEEDED: ['환불 필요', 'red'],
  UNPAID: ['미입금', 'gray'],
  REFUNDED: ['미입금', 'gray'],
} as const;
const DECISIONS = {
  CONFIRMED: { tpl: 'TRIAL_ACCEPT', label: '체험 확정' },
  REJECTED: { tpl: 'TRIAL_REJECT', label: '체험 거절' },
  NO_SHOW: { tpl: 'TRIAL_NOSHOW', label: '체험 노쇼 처리' },
  ATTENDED: { tpl: 'TRIAL_CONVERT', label: '체험 출석 처리' },
};
const REJECT_REASONS = ['정원 마감', '일정 불가', '다른 시간 제안'];

export const isActiveTrial = (t: DashboardTrial) =>
  ['REQUESTED', 'CONFIRMED', 'ATTENDED'].includes(t.status) || t.payment_status === 'REFUND_NEEDED';

export const trialVars = (t: DashboardTrial) => ({
  name: t.name,
  target_date: t.target_date,
  start_time: t.start_time,
  class_title: t.class_title,
  price: won(t.price),
});

type Props = {
  dashboard: Dashboard;
  trial: DashboardTrial;
  reload: () => Promise<void>;
  onNotice: (notice: Notice) => void;
  onConvert: () => void;
};

export function TrialCard({ dashboard, trial: t, reload, onNotice, onConvert }: Props) {
  const { notify, showError } = useInstructorToast();
  const attempt = useAction();
  const { send, copy } = useShare();
  const { code } = dashboard.studio;
  const [deciding, runDecide] = useBusy(`trial-decision:${code}:${t.id}`);
  const [closing, runClose] = useBusy(`trial-close:${code}:${t.id}`);
  const [refunding, runRefund] = useBusy(`trial-refund:${code}:${t.id}`);
  const [rejectReason, setRejectReason] = useState<string>();
  const [confirming, setConfirming] = useState(false);

  const isOtherDepositor = !!t.depositor_name && t.depositor_name !== t.name;
  const ended = ['REJECTED', 'EXPIRED', 'CANCELLED'].includes(t.status);
  const preview = renderTpl(
    dashboard,
    ended ? 'TRIAL_REJECT' : t.status === 'ATTENDED' ? 'TRIAL_CONVERT' : 'TRIAL_ACCEPT',
    'soft',
    trialVars(t),
  );
  const cls = dashboard.classes.find((c) => c.id === t.class_id);
  const closedDay =
    (t.status === 'REQUESTED' || t.status === 'CONFIRMED') &&
    [...(cls?.closed_dates || '').split(','), ...dashboard.studio.closed_dates.split(',')].includes(t.target_date);
  const main = closedDay ? 'secondary' : 'primary';
  const acceptLabel = t.price > 0 && t.payment_status !== 'CONFIRMED' ? '입금 확인 · 확정' : '수락 · 확정';
  const smsLabel = ended ? '환불 문자' : t.status === 'ATTENDED' ? '전환 문자' : '확정 문자';
  const [payLabel, payColor] = PAY_TOKENS[t.payment_status];
  const sms = (message: string) => send('SMS', message, { phone: t.phone });

  const decide = (decision: keyof typeof DECISIONS, note: string) =>
    runDecide(async () => {
      try {
        const { booking: b } = await api<{ booking: DashboardTrial }>(`/api/trials/${t.id}/decision`, {
          method: 'POST',
          body: JSON.stringify({ decision, note }),
        });
        if (code !== readRoute().studio) return;
        setRejectReason(undefined);
        notify(
          decision === 'CONFIRMED'
            ? '체험을 확정했어요. 안내 문자를 보내 보세요.'
            : decision === 'REJECTED'
              ? b.payment_status === 'REFUND_NEEDED'
                ? '거절했어요. 환불 필요로 표시했어요.'
                : '거절했어요.'
              : decision === 'ATTENDED'
                ? '체험 출석 처리했어요.'
                : '노쇼 처리했어요.',
        );
        onNotice({
          title: `${b.name}님 ${DECISIONS[decision].label}`,
          name: b.name,
          phone: b.phone,
          msg: renderTpl(dashboard, DECISIONS[decision].tpl, 'soft', trialVars(b)),
        });
        await reload();
      } catch (e) {
        showError((e as Error).message);
        if (e instanceof ApiError && e.status === 409) await reload();
      }
    });

  return (
    <Card variant={t.payment_status === 'REFUND_NEEDED' ? 'yellow' : 'default'}>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <VStack gap={1}>
            <DetailTip
              label={t.name}
              lines={[fmtPhone(t.phone), !!t.depositor_name && !isOtherDepositor && `입금자 ${t.depositor_name}`]}>
              <Text weight="bold">{t.name}</Text>
            </DetailTip>
            <Text type="supporting">{`${dateText(t.target_date)} ${t.start_time} ${t.class_title} · ${won(t.price)}`}</Text>
            {isOtherDepositor && <Text type="supporting">{`입금자 ${t.depositor_name}`}</Text>}
            {t.memo && (
              <Text type="supporting" color="accent">
                {t.memo}
              </Text>
            )}
          </VStack>
          <VStack gap={1} align="end">
            <Token label={STATUS_LABELS[t.status] || t.status} color={TRIAL_STATUS_COLORS[t.status]} />
            {closedDay && <Token label="휴강일" color="red" />}
            <Token label={payLabel} color={payColor} />
          </VStack>
        </HStack>
        {rejectReason ? (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              거절 사유 선택 · 수강생 화면에 보여요
            </Text>
            <HStack gap={2} wrap="wrap">
              {REJECT_REASONS.map((reason) => (
                <ToggleButton
                  key={reason}
                  label={reason}
                  isPressed={rejectReason === reason}
                  onPressedChange={() => setRejectReason(reason)}
                />
              ))}
            </HStack>
            <HStack gap={2} wrap="wrap">
              <Button
                label={`${t.name} 거절 확정`}
                variant="destructive"
                isLoading={deciding}
                onClick={() => decide('REJECTED', rejectReason)}>
                거절 확정
              </Button>
              <Button label={`${t.name} 거절 닫기`} variant="ghost" onClick={() => setRejectReason(undefined)}>
                닫기
              </Button>
            </HStack>
          </VStack>
        ) : (
          <HStack gap={2} wrap="wrap">
            {t.status === 'REQUESTED' && (
              <>
                <Button
                  label={`${t.name} ${acceptLabel}`}
                  variant={main}
                  isLoading={deciding}
                  onClick={() => decide('CONFIRMED', '입금 확인')}>
                  {acceptLabel}
                </Button>
                <Button label={`${t.name} 거절`} onClick={() => setRejectReason(REJECT_REASONS[0])}>
                  거절
                </Button>
              </>
            )}
            {t.status === 'CONFIRMED' && (
              <>
                <Button label={`${t.name} 출석 완료`} variant={main} isLoading={deciding} onClick={() => decide('ATTENDED', '')}>
                  출석 완료
                </Button>
                <Button label={`${t.name} 노쇼`} isDisabled={deciding} onClick={() => decide('NO_SHOW', '노쇼')}>
                  노쇼
                </Button>
                <Button
                  label={`${t.name} 노쇼 문자`}
                  variant="ghost"
                  onClick={() => sms(renderTpl(dashboard, 'TRIAL_NOSHOW', 'soft', trialVars(t)))}>
                  노쇼 문자
                </Button>
              </>
            )}
            {t.status === 'ATTENDED' && (
              <>
                <Button label={`${t.name} 본 등록 전환`} variant="primary" onClick={onConvert}>
                  본 등록 전환
                </Button>
                <Button label={`${t.name} 목록에서 내리기`} isLoading={closing} onClick={() => setConfirming(true)}>
                  목록에서 내리기
                </Button>
              </>
            )}
            {closedDay && (
              <Button
                label={`${t.name} 휴강 안내 문자`}
                variant="primary"
                onClick={() =>
                  sms(
                    renderTpl(dashboard, 'CLASS_CLOSED', 'soft', {
                      target_date: t.target_date,
                      class_title: t.class_title,
                    }),
                  )
                }>
                휴강 안내 문자
              </Button>
            )}
            {t.payment_status === 'REFUND_NEEDED' && (
              <Button
                label={`${t.name} 환불 완료`}
                variant={t.status === 'ATTENDED' ? 'secondary' : 'primary'}
                isLoading={refunding}
                onClick={() =>
                  runRefund(async () => {
                    await attempt(async () => {
                      await api(`/api/trials/${t.id}/refunded`, { method: 'POST' });
                      notify('환불 완료로 처리했어요.');
                      await reload();
                    });
                  })
                }>
                환불 완료
              </Button>
            )}
            <Button label={`${t.name} ${smsLabel}`} variant="ghost" onClick={() => sms(preview)}>
              {smsLabel}
            </Button>
            <Button label={`${t.name} 복사`} variant="ghost" onClick={() => copy(preview)}>
              복사
            </Button>
          </HStack>
        )}
      </VStack>
      <AlertDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="이 체험 건을 할 일 목록에서 내릴까요?"
        description={`체험 · ${t.name}`}
        cancelLabel="닫기"
        actionLabel="목록에서 내리기"
        actionVariant="primary"
        onAction={() => {
          setConfirming(false);
          runClose(async () => {
            await attempt(async () => {
              await api(`/api/trials/${t.id}/close`, { method: 'POST' });
              notify('목록에서 내렸어요.');
              await reload();
            });
          });
        }}
      />
    </Card>
  );
}
