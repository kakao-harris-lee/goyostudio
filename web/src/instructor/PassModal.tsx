import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api } from '../lib/api';
import { PAY_LABELS, won } from '../lib/format';
import { readRoute } from '../lib/route';
import { renderTpl } from '../lib/templates';
import type {
  Dashboard,
  DashboardProduct,
  DashboardTrial,
  InstructorMember,
  Member,
  PaymentMethod,
} from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { keepMemberToast } from './memberToasts';
import type { Notice } from './NoticeBanner';

export type PassTarget =
  { kind: 'TRIAL'; trial: DashboardTrial } | { kind: 'REGISTER' | 'EXTEND'; member: InstructorMember };

const PASS_TEXT = {
  TRIAL: {
    title: (name: string) => `${name}님 본 등록 전환`,
    note: '체험 정보(이름·연락처·주의 부위)가 정식 회원으로 복사돼요.',
    submit: '회원 전환 완료',
    receiptNote: '전환하면 할 일 탭에 현금영수증 발급 카드가 남아요.',
  },
  REGISTER: {
    title: (name: string) => `${name}님 등록 승인`,
    note: '승인하면 바로 출석할 수 있어요.',
    submit: '승인',
    receiptNote: '승인하면 할 일 탭에 현금영수증 발급 카드가 남아요.',
  },
  EXTEND: {
    title: (name: string) => `${name}님 수강권 연장`,
    note: '기존 만료일 뒤로 이어서 연장돼요.',
    submit: '연장',
    receiptNote: '연장하면 할 일 탭에 현금영수증 발급 카드가 남아요.',
  },
};

type Open = { target: PassTarget; productId: number; pay: PaymentMethod };

type Options = { dashboard: Dashboard; reload: () => Promise<void>; onNotice: (notice: Notice) => void };

export function usePassModal(options: Options) {
  const showError = useErrorToast();
  const [state, setState] = useState<Open | null>(null);

  const open = (target: PassTarget) => {
    const products = options.dashboard.products.filter((p) => p.is_active);
    if (!products.length) return showError('등록된 수강권이 없어요. 설정에서 수강권을 추가해 주세요.');
    const preferred = target.kind !== 'TRIAL' && products.find((p) => p.id === target.member.preferred_product_id);
    setState({ target, productId: (preferred || products[0]).id, pay: 'TRANSFER' });
  };

  const element = state && (
    <PassDialog
      {...options}
      state={state}
      onPick={(patch) => setState({ ...state, ...patch })}
      onClose={() => setState(null)}
      // 요청 중에 닫고 다른 회원으로 다시 열었으면 그 창은 닫지 않는다
      onDone={(target) => setState((now) => (now?.target === target ? null : now))}
    />
  );
  return { open, element };
}

type DialogProps = Options & {
  state: Open;
  onPick: (patch: Partial<Open>) => void;
  onClose: () => void;
  onDone: (target: PassTarget) => void;
};

function PassDialog({ dashboard, reload, onNotice, state, onPick, onClose, onDone }: DialogProps) {
  const toast = useToast();
  const showError = useErrorToast();
  const { target, productId, pay } = state;
  const { code } = dashboard.studio;
  const id = target.kind === 'TRIAL' ? target.trial.id : target.member.id;
  const name = target.kind === 'TRIAL' ? target.trial.name : target.member.name;
  const [busy, run] = useBusy(`pass:${code}:${target.kind}:${id}`);
  const text = PASS_TEXT[target.kind];
  const picked = dashboard.products.find((p) => p.id === productId);
  const expired = target.kind === 'EXTEND' && target.member.status.end_date < dashboard.today;

  const submit = () =>
    run(async () => {
      const url =
        target.kind === 'TRIAL'
          ? `/api/trials/${id}/convert`
          : `/api/members/${id}/${target.kind === 'REGISTER' ? 'activate' : 'extend'}`;
      try {
        const { member } = await api<{ member: Member & { phone: string } }>(url, {
          method: 'POST',
          body: JSON.stringify({ product_id: productId, payment_method: pay }),
        });
        if (code !== readRoute().studio) return;
        onDone(target);
        onNotice({
          name: member.name,
          phone: member.phone,
          msg: renderTpl(dashboard, target.kind === 'EXTEND' ? 'RENEWAL_DONE' : 'REGISTER_DONE', 'soft', {
            name: member.name,
            remain: member.status.remain_text,
            end_date: member.status.end_date,
          }),
        });
        keepMemberToast(
          toast({
            body:
              target.kind === 'TRIAL'
                ? `${member.name}님이 정식 회원으로 전환됐어요!`
                : target.kind === 'REGISTER'
                  ? '수강권이 부여되어 바로 출석할 수 있어요!'
                  : '수강권이 연장됐어요.',
          }),
        );
        await reload();
      } catch (e) {
        showError((e as Error).message);
      }
    });

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520}>
      <Layout
        padding={4}
        header={<DialogHeader title={text.title(name)} onOpenChange={onClose} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              <Text type="supporting" color="secondary">
                {expired ? '만료된 수강권이라 오늘부터 기간을 계산해요.' : text.note}
              </Text>
              <RadioList
                label="부여할 수강권"
                value={String(productId)}
                onChange={(value) => onPick({ productId: Number(value) })}
              >
                {dashboard.products
                  .filter((p) => p.is_active)
                  .map((p) => (
                    <RadioListItem key={p.id} value={String(p.id)} label={`${p.title} (${p.days}일 · ${won(p.price)})`} />
                  ))}
              </RadioList>
              <RadioList label="결제 수단" value={pay} onChange={(value) => onPick({ pay: value as PaymentMethod })}>
                {Object.entries(PAY_LABELS).map(([value, label]) => (
                  <RadioListItem key={value} value={value} label={label} />
                ))}
              </RadioList>
              {pay !== 'CARD' && picked && picked.price >= 100000 && <Banner status="warning" title={text.receiptNote} />}
              {target.kind === 'EXTEND' && picked && (
                <ExtendNotice dashboard={dashboard} member={target.member} product={picked} />
              )}
              <Button label={text.submit} variant="primary" size="lg" isLoading={busy} onClick={submit} />
            </VStack>
          </LayoutContent>
        }
      />
    </Dialog>
  );
}

type NoticeProps = { dashboard: Dashboard; member: InstructorMember; product: DashboardProduct };

function ExtendNotice({ dashboard, member, product }: NoticeProps) {
  const { pass } = member;
  if (!pass || pass.pass_type !== 'BOTH') return null;
  const remain = Math.max(0, (pass.total_count || 0) - (pass.used_count || 0));
  if (!remain) return null;
  if (product.pass_type !== 'BOTH') {
    return <Banner status="warning" title={`수강권 종류가 바뀌어 남은 ${remain}회는 사라져요.`} />;
  }
  const daysPast = Math.floor((Date.parse(dashboard.today) - Date.parse(member.status.end_date)) / 86400000);
  return daysPast <= dashboard.studio.grace_days ? (
    <Banner status="info" title={`남은 ${remain}회에 ${product.total_count}회를 더해요.`} />
  ) : (
    <Banner status="warning" title={`유예 기간이 지나 남은 ${remain}회는 이어지지 않아요.`} />
  );
}
