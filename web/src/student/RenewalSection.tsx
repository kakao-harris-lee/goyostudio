import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { FieldStatus } from '@astryxdesign/core/FieldStatus';
import { HStack } from '@astryxdesign/core/HStack';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { won, PAY_LABELS } from '../lib/format';
import type { Member, PaymentMethod, PendingRenewal, Product, Studio } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { ContactButtons } from '../shared/ContactButtons';
import { PaymentGuide } from '../shared/PaymentGuide';

const PAY_CHOICES: [PaymentMethod, string][] = [
  ['TRANSFER', '계좌이체'],
  ['CARD', '현장 카드'],
  ['CASH', '현금'],
];
const REFUND_LINES: Record<string, string> = {
  NEEDED: '내신 금액은 운영자가 확인 후 환불해 드려요.',
  DONE: '환불이 완료됐어요.',
};

type Props = {
  studio: Studio;
  member: Member;
  products: Product[];
  canRenew: boolean;
  onChange: (member: Member) => void;
  triggerClassName?: string;
};

export function RenewalSection({ studio, member, products, canRenew, onChange, triggerClassName }: Props) {
  const toast = useToast();
  const showError = useErrorToast();
  const [busy, run] = useBusy(`renewal:${member.id}`);
  const [isGuideOpen, setGuideOpen] = useState(false);
  const [productId, setProductId] = useState<number | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('TRANSFER');
  const [depositor, setDepositor] = useState('');
  const [error, setError] = useState('');
  const { pending_renewal: pending, rejected_renewal: rejected } = member;
  const product = products.find((p) => p.id === productId) ?? products[0];
  const refundLine = REFUND_LINES[rejected?.refund_status ?? ''];

  const closeGuide = () => {
    setGuideOpen(false);
    setDepositor('');
    setError('');
  };

  const submit = () =>
    run(async () => {
      setError('');
      try {
        const res = await api<{ message: string; renewal: PendingRenewal }>('/api/renewals', {
          method: 'POST',
          body: JSON.stringify({
            member_id: member.id,
            phone_last4: member.phone_last4,
            product_id: product.id,
            payment_method: payMethod,
            depositor_name: depositor.trim(),
          }),
        });
        toast({ body: res.message });
        closeGuide();
        onChange({
          ...member,
          pending_renewal: res.renewal,
          rejected_renewal: rejected?.refund_status === 'NEEDED' ? rejected : null,
        });
      } catch (e) {
        if (e instanceof ApiError && e.status === 400) setError(e.message);
        else showError((e as Error).message);
      }
    });

  return (
    <>
      {rejected && (
        <Card variant="red">
          <VStack gap={2}>
            <Text>
              <Text weight="bold">{pending ? '이전 ' : ''}재등록 요청이 반려됐어요</Text>
              {rejected.decision_note ? ` · ${rejected.decision_note}` : ''}
            </Text>
            {refundLine && <Text>{refundLine}</Text>}
            <ContactButtons
              phone={studio.phone}
              smsBody={`[${member.name}] 재등록 반려 안내를 확인했어요.`}
              smsLabel="운영자에게 문자로 알리기"
            />
          </VStack>
        </Card>
      )}
      {pending ? (
        <Card variant="yellow">
          <VStack gap={2}>
            <Text>
              <Text weight="bold">재등록 확인 대기 중</Text> · {pending.pass_title} ({won(pending.amount)} /{' '}
              {PAY_LABELS[pending.payment_method] ?? pending.payment_method})
            </Text>
            <Text>{studio.instructor_name} 확인하면 남은 횟수와 만료일이 자동으로 바뀌어요.</Text>
            <ContactButtons
              phone={studio.phone}
              smsBody={`[${member.name}] 재등록 요청 보냈어요. 확인 부탁드려요.`}
              smsLabel="운영자에게 문자로 알리기"
            />
          </VStack>
        </Card>
      ) : !canRenew ? null : !isGuideOpen ? (
        <VStack className={triggerClassName}>
          <Button label="재등록 안내 보기" variant="primary" size="lg" onClick={() => setGuideOpen(true)} />
        </VStack>
      ) : !product ? (
        <Card variant="muted">
          <VStack gap={2}>
            <Text>등록된 수강권이 없어요. 운영자에게 문의해 주세요.</Text>
            <ContactButtons phone={studio.phone} />
          </VStack>
        </Card>
      ) : (
        <Card>
          <VStack gap={4}>
            <VStack gap={1}>
              <Text weight="bold" color="accent">
                재등록 안내와 확인 요청
              </Text>
              {studio.renewal_guide && <Text type="supporting">{studio.renewal_guide}</Text>}
            </VStack>
            <RadioList
              label="희망 수강권 선택"
              value={String(product.id)}
              onChange={(value) => setProductId(Number(value))}
            >
              {products.map((p) => (
                <RadioListItem key={p.id} value={String(p.id)} label={`${p.title} (${p.days}일 · ${won(p.price)})`} />
              ))}
            </RadioList>
            <PaymentGuide studio={studio} amount={product.price} />
            <RadioList label="결제 수단" value={payMethod} onChange={(value) => setPayMethod(value as PaymentMethod)}>
              {PAY_CHOICES.map(([value, label]) => (
                <RadioListItem key={value} value={value} label={label} />
              ))}
            </RadioList>
            <TextInput
              label="입금자명 (회원명과 다를 때만 입력)"
              placeholder={member.name}
              value={depositor}
              onChange={(value) => {
                setDepositor(value.slice(0, 30));
                setError('');
              }}
            />
            {error && <FieldStatus type="error" message={error} variant="detached" />}
            <VStack gap={2}>
              <Button label="재등록 확인 요청하기" variant="primary" size="lg" isLoading={busy} onClick={submit} />
              <Button label="안내 접기" variant="ghost" isDisabled={busy} onClick={closeGuide} />
            </VStack>
          </VStack>
        </Card>
      )}
    </>
  );
}
