import { Banner } from '@astryxdesign/core/Banner';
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
import type { Notice } from './NoticeBanner';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';

const CUSTOM = '직접 입력';
const REASONS = ['입금이 확인되지 않았어요', '금액이 맞지 않아요', '수강권을 다시 골라 주세요', CUSTOM];

type Props = {
  dashboard: Dashboard;
  request: DashboardRenewal;
  reload: () => Promise<void>;
  onNotice: (notice: Notice) => void;
};

export function RenewalCard({ dashboard, request: r, reload, onNotice }: Props) {
  const { notify, showError } = useInstructorToast();
  const attempt = useAction();
  const { code } = dashboard.studio;
  const [approving, runApprove] = useBusy(`renewal-approve:${code}:${r.id}`);
  const [rejecting, runReject] = useBusy(`renewal-reject:${code}:${r.id}`);
  const [refunding, runRefund] = useBusy(`renewal-refund:${code}:${r.id}`);
  const [form, setForm] = useState<{ reason: string; note: string; refund: boolean; error: string }>();
  const pay = PAY_LABELS[r.payment_method] || r.payment_method;

  if (r.status === 'REJECTED') {
    return (
      <Card variant="yellow">
        <VStack gap={2}>
          <HStack gap={2} justify="between" align="start">
            <VStack gap={1}>
              <Text weight="bold">{`재등록 반려 · ${r.member_name}`}</Text>
              <Text type="supporting">{`${r.pass_title} · ${won(r.amount)} · ${pay}`}</Text>
              <Text type="supporting" color="secondary">
                {`입금자: ${r.depositor_name || r.member_name} · 사유: ${r.decision_note}`}
              </Text>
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
                    await reload();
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
        await reload();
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
  const isCashOver = (r.payment_method === 'TRANSFER' || r.payment_method === 'CASH') && r.amount >= 100000;
  return (
    <Card variant="muted">
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <VStack gap={1}>
            <Text weight="bold" color="accent">{`재등록 요청 · ${r.member_name}`}</Text>
            <Text type="supporting">{`${r.pass_title} (+${r.add_days}일) · ${won(r.amount)} · ${pay}`}</Text>
            <Text type="supporting" color="secondary">
              {`입금자: ${r.depositor_name || r.member_name} · ${timeText(r.requested_at)}`}
            </Text>
          </VStack>
          <Token label="확인 대기" color="yellow" />
        </HStack>
        {isCashOver && (
          <Banner
            status="warning"
            title={`10만 원 이상 ${pay} 결제예요. 승인하고 5일 안에 현금영수증을 발급해 주세요.`}
          />
        )}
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
            <Button label={`${r.member_name} 반려`} onClick={() => setForm({ reason: REASONS[0], note: '', refund: false, error: '' })}>
              반려
            </Button>
          </HStack>
        )}
      </VStack>
    </Card>
  );
}
