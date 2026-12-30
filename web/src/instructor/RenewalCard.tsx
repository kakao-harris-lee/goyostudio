import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { PAY_LABELS, timeText, won } from '../lib/format';
import { readRoute } from '../lib/route';
import { renderTpl } from '../lib/templates';
import type { Dashboard, DashboardRenewal, Member } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { errorStatus } from '../student/formParts';
import { DetailTip } from './DetailTip';
import type { Notice } from './NoticeBanner';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { useLeave, type Reload } from './useLeave';

const CUSTOM = '직접 입력';
const REASONS = ['입금이 확인되지 않았어요', '금액이 맞지 않아요', '수강권을 다시 골라 주세요', CUSTOM];

type Props = {
  dashboard: Dashboard;
  request: DashboardRenewal;
  reload: Reload;
  onNotice: (notice: Notice) => void;
};

export function RenewalCard({ dashboard, request: r, reload, onNotice }: Props) {
  const { notify, showError } = useInstructorToast();
  const attempt = useAction();
  const { ref, leave } = useLeave(reload);
  const { code } = dashboard.studio;
  const [approving, runApprove] = useBusy(`renewal-approve:${code}:${r.id}`);
  const [rejecting, runReject] = useBusy(`renewal-reject:${code}:${r.id}`);
  const [refunding, runRefund] = useBusy(`renewal-refund:${code}:${r.id}`);
  const [form, setForm] = useState<{ reason: string; note: string; refund: boolean; error: string }>();
  const pay = PAY_LABELS[r.payment_method] || r.payment_method;
  const depositor = `입금자 ${r.depositor_name || r.member_name}`;
  const isOtherDepositor = !!r.depositor_name && r.depositor_name !== r.member_name;

  if (r.status === 'REJECTED') {
    return (
      <Card ref={ref} variant="yellow">
        <VStack gap={2}>
          <HStack gap={2} justify="between" align="start">
            <VStack gap={1}>
              <DetailTip label={r.member_name} lines={[r.pass_title, pay, !isOtherDepositor && depositor]}>
                <Text weight="bold">{r.member_name}</Text>
              </DetailTip>
              <Text type="supporting">{`${won(r.amount)} · 반려 사유: ${r.decision_note}`}</Text>
              {isOtherDepositor && <Text type="supporting">{depositor}</Text>}
            </VStack>
            <Token label="환불 필요" color="red" />
          </HStack>
          <HStack>
            <Button
              label={`${r.member_name} 환불 완료`}
              variant="primary"
              isLoading={refunding}
              onClick={() =>
                runRefund(async () => {
                  await attempt(async () => {
                    await api(`/api/renewals/${r.id}/refunded`, { method: 'POST' });
                    notify('환불 완료로 처리했어요.');
                    await leave();
                  });
                })
              }>
              환불 완료
            </Button>
          </HStack>
        </VStack>
      </Card>
    );
  }

  const approve = () =>
    runApprove(async () => {
      await attempt(async () => {
        const { member } = await api<{ member: Member }>(`/api/renewals/${r.id}/approve`, { method: 'POST' });
        if (code !== readRoute().studio) return;
        onNotice({
          name: r.member_name,
          phone: r.phone,
          msg: renderTpl(dashboard, 'RENEWAL_DONE', 'soft', {
            name: member.name,
            remain: member.status.remain_text,
            end_date: member.status.end_date,
          }),
        });
        notify(`${r.member_name}님 연장을 승인했어요.`);
        await leave();
      });
    });

  const reject = () => {
    if (!form) return;
    const note = form.reason === CUSTOM ? form.note.trim() : form.reason;
    if (!note) return setForm({ ...form, error: '반려 사유를 입력해 주세요.' });
    runReject(async () => {
      try {
        await api(`/api/renewals/${r.id}/reject`, {
          method: 'POST',
          body: JSON.stringify({ note, refund_needed: form.refund }),
        });
        if (code !== readRoute().studio) return;
        notify(form.refund ? '반려했어요. 환불 필요로 표시했어요.' : '재등록 요청을 반려했어요.');
        onNotice({
          title: `${r.member_name}님 재등록 반려`,
          name: r.member_name,
          phone: r.phone,
          msg: renderTpl(dashboard, 'RENEWAL_REJECT', 'soft', { name: r.member_name, reason: note }),
        });
        setForm(undefined);
        await reload();
      } catch (e) {
        showError((e as Error).message);
        if (e instanceof ApiError && e.status === 409) await reload();
      }
    });
  };

  const approveLabel = `${r.payment_method === 'CARD' ? '결제' : '입금'} 확인 · 연장 승인`;
  const isCashOver =
    dashboard.studio.cash_receipt_enabled &&
    (r.payment_method === 'TRANSFER' || r.payment_method === 'CASH') &&
    r.amount >= 100000;
  return (
    <Card ref={ref} variant="muted">
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <VStack gap={1}>
            <DetailTip
              label={r.member_name}
              lines={[
                `+${r.add_days}일`,
                pay,
                !isOtherDepositor && depositor,
                `${timeText(r.requested_at)} 요청`,
                isCashOver && '승인하고 5일 안에 현금영수증을 발급해 주세요.',
              ]}>
              <Text weight="bold" color="accent">
                {r.member_name}
              </Text>
            </DetailTip>
            <Text type="supporting">{`${r.pass_title} · ${won(r.amount)}`}</Text>
            {isOtherDepositor && <Text type="supporting">{depositor}</Text>}
          </VStack>
          <VStack gap={1} align="end">
            <Token label="확인 대기" color="yellow" />
            {isCashOver && <Token label="현금영수증 대상" color="blue" />}
          </VStack>
        </HStack>
        {form ? (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              반려 사유 선택 · 수강생 화면에 보여요
            </Text>
            <HStack gap={2} wrap="wrap">
              {REASONS.map((reason) => (
                <ToggleButton
                  key={reason}
                  label={reason}
                  isPressed={form.reason === reason}
                  onPressedChange={() => setForm({ ...form, reason, error: '' })}
                />
              ))}
            </HStack>
            {form.reason === CUSTOM && (
              <TextInput
                label="반려 사유"
                isLabelHidden
                placeholder="사유를 입력해 주세요"
                value={form.note}
                status={errorStatus(form.error)}
                onChange={(note) => setForm({ ...form, note: note.slice(0, 50), error: '' })}
              />
            )}
            <CheckboxInput
              label="돈을 이미 받았어요 (환불 필요)"
              value={form.refund}
              onChange={(refund) => setForm({ ...form, refund })}
            />
            <HStack gap={2} wrap="wrap">
              <Button label={`${r.member_name} 반려 확정`} variant="destructive" isLoading={rejecting} onClick={reject}>
                반려 확정
              </Button>
              <Button label={`${r.member_name} 반려 닫기`} variant="ghost" onClick={() => setForm(undefined)}>
                닫기
              </Button>
            </HStack>
          </VStack>
        ) : (
          <HStack gap={2} wrap="wrap">
            <Button label={`${r.member_name} ${approveLabel}`} variant="primary" isLoading={approving} onClick={approve}>
              {approveLabel}
            </Button>
            <Button
              label={`${r.member_name} 반려`}
              isDisabled={approving}
              onClick={() => setForm({ reason: REASONS[0], note: '', refund: false, error: '' })}
            >
              반려
            </Button>
          </HStack>
        )}
      </VStack>
    </Card>
  );
}
