import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api } from '../lib/api';
import { PAY_LABELS } from '../lib/format';
import { readRoute } from '../lib/route';
import type { InstructorMember, PaymentMethod } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useInstructorToast } from './toasts';

type Props = {
  code: string;
  member: InstructorMember;
  reload: () => Promise<void>;
  onClose: () => void;
  onDone: (memberId: number) => void;
};

export function CancelPassDialog({ code, member, reload, onClose, onDone }: Props) {
  const { notify, showError } = useInstructorToast();
  const [busy, run] = useBusy(`pass-cancel:${code}:${member.id}`);
  const [refund, setRefund] = useState('0');
  const [pay, setPay] = useState<PaymentMethod>('TRANSFER');

  const submit = () =>
    run(async () => {
      const amount = Number(refund || 0);
      try {
        await api(`/api/members/${member.id}/pass/cancel`, {
          method: 'POST',
          body: JSON.stringify({ refund_amount: amount, ...(amount > 0 ? { payment_method: pay } : {}) }),
        });
        if (code !== readRoute().studio) return;
        onDone(member.id);
        notify(`${member.name}님 수강권을 취소했어요.`);
      } catch (e) {
        showError((e as Error).message);
      }
      await reload();
    });

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={520}>
      <Layout
        padding={4}
        header={<DialogHeader title={`${member.name}님 수강권 취소`} onOpenChange={onClose} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              <Text type="supporting" color="secondary">
                회원과 출석 기록은 남아요. 취소한 수강권은 복원할 수 있어요.
              </Text>
              <TextInput
                label="환불 금액 (원)"
                inputMode="numeric"
                size="lg"
                value={refund}
                onChange={(value) => setRefund(value.replace(/\D/g, '').slice(0, 7))}
              />
              <RadioList
                label="환불 수단 (금액이 있을 때)"
                value={pay}
                onChange={(value) => setPay(value as PaymentMethod)}
              >
                {Object.entries(PAY_LABELS).map(([value, label]) => (
                  <RadioListItem key={value} value={value} label={label} />
                ))}
              </RadioList>
              <Button label="수강권 취소" variant="destructive" size="lg" isLoading={busy} onClick={submit} />
            </VStack>
          </LayoutContent>
        }
      />
    </Dialog>
  );
}
