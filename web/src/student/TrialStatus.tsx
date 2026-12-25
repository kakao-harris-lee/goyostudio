import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { Token } from '@astryxdesign/core/Token';
import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { dateText, won } from '../lib/format';
import { navigate } from '../lib/route';
import type { Studio, TrialApplication, TrialBooking } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { ContactButtons } from '../shared/ContactButtons';
import { PaymentGuide } from '../shared/PaymentGuide';
import { DepositorForm } from './formParts';

function statusBadge(b: TrialBooking) {
  if (b.status === 'EXPIRED') return { label: '자동 취소', color: 'gray' } as const;
  if (b.status === 'REJECTED' || b.status === 'CANCELLED') return { label: '신청 취소 · 마감', color: 'red' } as const;
  if (b.status === 'CONFIRMED') return { label: '예약 확정', color: 'green' } as const;
  if (b.status !== 'REQUESTED') return { label: '처리 완료', color: 'gray' } as const;
  if (b.payment_status === 'PAID_REPORTED') return { label: '입금 확인 요청 완료', color: 'green' } as const;
  return { label: '신청 접수 · 입금 대기', color: 'yellow' } as const;
}

function expiryText(iso: string) {
  const at = new Date(iso);
  const minutes = at.getMinutes() ? ` ${at.getMinutes()}분` : '';
  return `${at.getMonth() + 1}월 ${at.getDate()}일 ${at.getHours() < 12 ? '오전' : '오후'} ${at.getHours() % 12 || 12}시${minutes}`;
}

type Props = {
  studio: Studio;
  result: TrialApplication;
  onChange: (bookingId: number, next: (current: TrialApplication) => TrialApplication) => void;
  onRefresh: (result: TrialApplication) => Promise<void>;
  onReset: () => void;
};

export function TrialStatus({ studio, result, onChange, onRefresh, onReset }: Props) {
  const toast = useToast();
  const showError = useErrorToast();
  const [busy, run] = useBusy(`trial-cancel:${result.booking.id}`);
  const [isConfirmOpen, setConfirmOpen] = useState(false);
  const { booking: b, payment_guide: guide, phone, depositor_name: depositor } = result;
  const badge = statusBadge(b);
  const reported = b.payment_status === 'PAID_REPORTED';

  const reportPaid = async (name: string) => {
    const res = await api<{ booking: TrialBooking }>(`/api/trials/${b.id}/paid`, {
      method: 'POST',
      body: JSON.stringify({ phone, depositor_name: name }),
    });
    onChange(b.id, (now) => {
      const booking = { ...now.booking, ...res.booking };
      return { ...now, booking, depositor_name: name || booking.name };
    });
    toast({
      body:
        res.booking.payment_status === 'REFUND_NEEDED'
          ? '이미 취소된 신청이라 환불 대상으로 접수했어요.'
          : '입금 완료 알림을 보냈어요. 운영자가 확인하면 확정돼요.',
    });
  };

  const cancel = () =>
    run(async () => {
      try {
        const res = await api<{ booking: TrialBooking }>(`/api/trials/${b.id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ phone }),
        });
        onChange(b.id, (now) => ({ ...now, booking: { ...now.booking, ...res.booking } }));
        toast({ body: '신청을 취소했어요.' });
      } catch (e) {
        showError((e as Error).message);
        if (e instanceof ApiError && e.status === 409) await onRefresh(result);
      }
    });

  const notice = () => {
    if (b.status === 'EXPIRED' && b.payment_status !== 'REFUND_NEEDED' && b.payment_status !== 'REFUNDED') {
      return (
        <VStack gap={2}>
          <Banner
            status="info"
            title="입금 확인 요청이 없어 취소됐어요 · 다시 신청할 수 있어요"
            description={guide.price > 0 ? '이미 입금하셨다면 운영자에게 알려 주세요' : undefined}
          />
          <ContactButtons phone={studio.phone} />
        </VStack>
      );
    }
    if (b.status === 'CANCELLED' && b.payment_status === 'REFUND_NEEDED') {
      return (
        <VStack gap={2}>
          <Banner status="info" title="신청을 취소했어요 · 입금하신 금액은 운영자가 확인 후 환불해 드려요" />
          <ContactButtons phone={studio.phone} />
        </VStack>
      );
    }
    if (b.status === 'REJECTED' || b.status === 'CANCELLED' || b.status === 'EXPIRED') {
      const refund = {
        REFUND_NEEDED: '입금하신 금액은 운영자가 확인 후 환불해 드려요',
        REFUNDED: '환불이 완료됐어요',
      }[b.payment_status as string];
      return (
        <VStack gap={2}>
          <Banner
            status="info"
            title={`${b.status === 'CANCELLED' ? '신청을 취소했어요' : '신청이 마감됐어요'} · ${refund ?? '다른 날짜로 다시 신청할 수 있어요'}`}
            description={
              [b.decision_note && `거절 사유: ${b.decision_note}`, !refund && guide.price > 0 && '이미 입금하셨다면 운영자에게 알려 주세요']
                .filter(Boolean)
                .join(' · ') || undefined
            }
          />
          <ContactButtons phone={studio.phone} />
        </VStack>
      );
    }
    if (b.status === 'CONFIRMED') {
      return <Banner status="info" title="예약이 확정됐어요. 수업 시간에 맞춰 와 주세요." />;
    }
    if (b.status !== 'REQUESTED') return <Banner status="info" title="체험이 처리 완료됐어요." />;
    return (
      <VStack gap={2}>
        <PaymentGuide studio={studio} amount={guide.price} bankInfo={guide.bank_info} />
        {reported ? (
          <VStack gap={2}>
            <Banner
              status="info"
              title={`${depositor ? `입금자명 ${depositor}으로 ` : ''}확인을 요청했어요.`}
              description={`${studio.instructor_name} 확인 후 문자로 확정 안내를 드려요!`}
            />
            <ContactButtons
              phone={studio.phone}
              smsBody={`[${b.name}] 체험 신청하고 입금했어요. 확인 부탁드려요.`}
              smsLabel="운영자에게 문자로 알리기"
            />
          </VStack>
        ) : (
          <VStack gap={2}>
            {b.expires_at && (
              <Text type="supporting" color="secondary">
                {expiryText(b.expires_at)}까지 입금 확인 요청이 없으면 신청이 자동으로 취소돼요
              </Text>
            )}
            <DepositorForm busyKey={`trial-paid:${b.id}`} defaultName={b.name} onSubmit={reportPaid} />
          </VStack>
        )}
      </VStack>
    );
  };

  return (
    <Card>
      <VStack gap={4}>
        <VStack gap={2}>
          <HStack>
            <Token label={badge.label} color={badge.color} />
          </HStack>
          <Heading level={1}>{b.class_title}</Heading>
          <Text color="secondary">
            {dateText(b.target_date)} {b.start_time} · {b.name}님 · 체험비 <Text weight="bold">{won(guide.price)}</Text>
          </Text>
        </VStack>
        {notice()}
        {(b.status === 'REQUESTED' || b.status === 'CONFIRMED') && (
          <Button label="신청 취소" variant="ghost" isLoading={busy} onClick={() => setConfirmOpen(true)} />
        )}
        {b.status === 'ATTENDED' && (
          <Button
            label="이어서 등록 카드 작성"
            variant="primary"
            size="lg"
            onClick={() => navigate({ mode: 'register' })}
          />
        )}
        <Button
          label={b.status === 'EXPIRED' ? '다시 신청하기' : '다른 체험 신청하기'}
          variant={b.status === 'EXPIRED' ? 'secondary' : 'ghost'}
          onClick={onReset}
        />
      </VStack>
      <AlertDialog
        isOpen={isConfirmOpen}
        onOpenChange={setConfirmOpen}
        title="체험 신청을 취소할까요?"
        description={`${dateText(b.target_date)} ${b.start_time} ${b.class_title}`}
        cancelLabel="닫기"
        actionLabel="신청 취소"
        onAction={() => {
          setConfirmOpen(false);
          cancel();
        }}
      />
    </Card>
  );
}
