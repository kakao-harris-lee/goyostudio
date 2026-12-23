import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useRef, type ReactNode } from 'react';
import { PAY_LABELS, won } from '../lib/format';
import type { PaymentKind, PaySummary } from '../lib/types';

export const PAID_KIND_LABELS: Record<PaymentKind, string> = {
  REGISTER: '등록',
  RENEWAL: '재등록',
  EXTEND: '연장',
  TRIAL: '체험',
  REFUND: '환불',
  REFUND_REVERSAL: '환불 취소',
};

const RECEIVABLE_LABELS = { REGISTER: '등록 카드', RENEWAL: '재등록', TRIAL: '체험' };

type Props = {
  pay: PaySummary;
  isThisMonth: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onCare: () => void;
};

export function PaySummaryCard({ pay, isThisMonth, isOpen, onToggle, onCare }: Props) {
  const toggleRef = useRef<HTMLButtonElement>(null);
  const waiting = isThisMonth && pay.receivable.count > 0;
  const title = `${Number(pay.month.slice(5))}월 받은 돈 ${won(pay.paid.total)}${
    waiting ? ` · 확인 대기 ${pay.receivable.count}건 ${won(pay.receivable.total)}` : ''
  }`;
  const sums = (totals: Record<string, number>, labels: Record<string, string>) =>
    Object.entries(labels)
      .filter(([key]) => totals[key])
      .map(([key, label]) => <Line key={key} label={label} amount={totals[key]} />);
  const methods = sums(pay.paid.by_method, PAY_LABELS);
  const kinds = sums(pay.paid.by_kind, PAID_KIND_LABELS);

  return (
    <Card padding={1}>
      <VStack gap={2}>
        <List>
          <ListItem
            label={<Text weight="bold">{title}</Text>}
            startContent={
              <IconButton
                ref={toggleRef}
                label={isOpen ? '접기' : '펼치기'}
                variant="ghost"
                icon={<Icon icon={isOpen ? 'chevronDown' : 'chevronRight'} />}
                aria-expanded={isOpen}
                onClick={onToggle}
              />
            }
            interactiveRef={toggleRef}
          />
        </List>
        {isOpen && (
          <Card variant="muted">
            <VStack gap={3}>
              {methods.length > 0 && <Group title="수단별">{methods}</Group>}
              {kinds.length > 0 && <Group title="종류별">{kinds}</Group>}
              {!methods.length && !kinds.length && (
                <Text type="supporting" color="secondary">
                  이 달에 받은 돈이 없어요
                </Text>
              )}
              {waiting && (
                <Group title="확인 대기">
                  {pay.receivable.items.map((item, i) => (
                    <Line
                      key={i}
                      label={`${RECEIVABLE_LABELS[item.kind]} · ${item.name}${
                        item.payment_status
                          ? ` · ${item.payment_status === 'PAID_REPORTED' ? '입금 보고' : '미입금'}`
                          : ''
                      }`}
                      amount={item.amount}
                    />
                  ))}
                  <Button label="할 일에서 확인" onClick={onCare} />
                </Group>
              )}
              {isThisMonth && pay.cash_receipt_needed > 0 && (
                <Text type="supporting" color="secondary">{`현금영수증 미발급 ${pay.cash_receipt_needed}건`}</Text>
              )}
            </VStack>
          </Card>
        )}
      </VStack>
    </Card>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <VStack gap={1}>
      <Text type="supporting" color="secondary">
        {title}
      </Text>
      {children}
    </VStack>
  );
}

function Line({ label, amount }: { label: string; amount: number }) {
  return (
    <HStack gap={2}>
      <StackItem size="fill">
        <Text type="supporting">{label}</Text>
      </StackItem>
      <StackItem>
        <Text type="supporting" weight="bold" hasTabularNumbers>
          {won(amount)}
        </Text>
      </StackItem>
    </HStack>
  );
}
