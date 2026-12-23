import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api } from '../lib/api';
import { dateText, fmtPhone } from '../lib/format';
import { navigate } from '../lib/route';
import { renderTpl } from '../lib/templates';
import type { Dashboard, InstructorMember } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { PassStatusToken } from '../shared/PassStatus';
import { CancelPassDialog } from './CancelPassDialog';
import { useKept } from './kept';
import { MEMBER_FILTERS, memberGroup, type MemberFilter } from './memberGroups';
import { useMemberWizard } from './MemberWizard';
import { NoticeBanner, type Notice } from './NoticeBanner';
import { usePassModal } from './PassModal';
import { QrPoster } from './QrPoster';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { useShare } from './useShare';

type Props = {
  dashboard: Dashboard;
  notice: Notice | null;
  onNotice: (notice: Notice | null) => void;
  reload: () => Promise<void>;
  onMessage: (memberId: number) => void;
};

export function Members({ dashboard, notice, onNotice, reload, onMessage }: Props) {
  const isWide = useMediaQuery('(min-width: 768px)');
  const { studio, members } = dashboard;
  const { send, copy } = useShare();
  const [query, setQuery] = useKept('members:query', '');
  const [filter, setFilter] = useKept<MemberFilter>('members:filter', 'ALL');
  const [showQr, setShowQr] = useState(false);
  const [cancelling, setCancelling] = useState<InstructorMember>();
  const memberWizard = useMemberWizard(dashboard, reload);
  const passModal = usePassModal({ dashboard, reload, onNotice });

  const registerMessage = renderTpl(dashboard, 'REGISTER_LINK', 'soft', {});
  const q = query.trim().toLowerCase();
  const count = (group: MemberFilter) =>
    group === 'ALL' ? members.length : members.filter((m) => memberGroup(m) === group).length;
  const list = members.filter(
    (m) =>
      (filter === 'ALL' || memberGroup(m) === filter) &&
      (!q || m.name.toLowerCase().includes(q) || m.phone_last4.includes(q)),
  );

  const row = (m: InstructorMember) => (
    <MemberRow
      key={m.id}
      dashboard={dashboard}
      member={m}
      reload={reload}
      onPass={(kind) => passModal.open({ kind, member: m })}
      onCancel={() => setCancelling(m)}
      onEdit={() => memberWizard.open(m)}
      onMessage={() => onMessage(m.id)}
    />
  );

  return (
    <VStack gap={4}>
      <Heading level={1}>회원</Heading>
      {notice && <NoticeBanner notice={notice} onClose={() => onNotice(null)} />}
      <Card variant="muted">
        <VStack gap={2}>
          <Text weight="bold" color="accent">
            신규 등록 카드 링크 보내기
          </Text>
          <HStack gap={2} wrap="wrap">
            <Button label="카톡 공유" variant="primary" onClick={() => send('SHARE', registerMessage)} />
            <Button label="문자" onClick={() => send('SMS', registerMessage)} />
            <Button label="복사" onClick={() => copy(registerMessage, '등록 링크를 복사했어요.')} />
            <Button label="QR 보기" onClick={() => setShowQr(true)} />
            <Button label="미리보기" variant="ghost" onClick={() => navigate({ mode: 'register' })} />
          </HStack>
        </VStack>
      </Card>
      <Button label="＋ 회원 직접 추가" variant="primary" size="lg" onClick={() => memberWizard.open()} />
      <VStack gap={2}>
        <TextInput
          label="회원 검색"
          isLabelHidden
          size="lg"
          placeholder="이름 또는 번호 뒤 4자리 검색"
          value={query}
          onChange={setQuery}
        />
        <HStack gap={2} wrap="wrap">
          {MEMBER_FILTERS.filter(([group]) => group === 'ALL' || group === filter || count(group)).map(
            ([group, label]) => (
              <ToggleButton
                key={group}
                label={`${label} ${count(group)}`}
                isPressed={filter === group}
                onPressedChange={() => setFilter(group)}
              />
            ),
          )}
        </HStack>
      </VStack>
      {isWide ? (
        <Grid columns={2} gap={3} align="start">
          {list.map((m) => (
            <Card key={m.id} padding={1}>
              <List>{row(m)}</List>
            </Card>
          ))}
        </Grid>
      ) : (
        list.length > 0 && (
          <Card padding={1}>
            <List hasDividers>{list.map(row)}</List>
          </Card>
        )
      )}
      {showQr && <QrPoster studio={studio} mode="register" onClose={() => setShowQr(false)} />}
      {cancelling && (
        <CancelPassDialog
          code={studio.code}
          member={cancelling}
          reload={reload}
          onClose={() => setCancelling(undefined)}
          onDone={(memberId) => setCancelling((now) => (now?.id === memberId ? undefined : now))}
        />
      )}
      {memberWizard.element}
      {passModal.element}
    </VStack>
  );
}

type RowProps = {
  dashboard: Dashboard;
  member: InstructorMember;
  reload: () => Promise<void>;
  onPass: (kind: 'REGISTER' | 'EXTEND') => void;
  onCancel: () => void;
  onEdit: () => void;
  onMessage: () => void;
};

function MemberRow({ dashboard, member: m, reload, onPass, onCancel, onEdit, onMessage }: RowProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const key = `${dashboard.studio.code}:${m.id}`;
  const [holdBusy, runHold] = useBusy(`hold:${key}`);
  const [restoreBusy, runRestore] = useBusy(`restore:${key}`);
  const [deleteBusy, runDelete] = useBusy(`member-delete:${key}`);
  const [confirming, setConfirming] = useState<'restore' | 'delete'>();
  const isPending = m.status.state === 'PENDING';
  const isCancelled = m.status.state === 'CANCELLED';
  const paused = m.pass?.status === 'PAUSED';
  const refundPending = dashboard.renewal_requests.some((r) => r.member_id === m.id && r.refund_status === 'NEEDED');
  const who = `${m.name} (${fmtPhone(m.phone)})`;

  const info = isPending
    ? `희망: ${m.preferred_pass || '-'} · 카드 제출됨`
    : isCancelled
      ? `${m.pass!.title} · ${dateText(m.pass!.cancelled_at!)} 취소`
      : `${m.pass?.title || '-'} · 만료 ${dateText(m.status.end_date)} · ${m.status.remain_text}${m.status.paused_at ? ` · 홀딩 시작 ${dateText(m.status.paused_at)}` : ''}`;

  const toggleHold = () =>
    runHold(async () => {
      await attempt(async () => {
        const res = await api<{ held_days?: number; pass: { end_date: string } }>(`/api/members/${m.id}`, {
          method: 'PUT',
          body: JSON.stringify({ pass_status: paused ? 'ACTIVE' : 'PAUSED' }),
        });
        notify(
          !paused
            ? '홀딩했어요.'
            : res.held_days
              ? `쉰 ${res.held_days}일만큼 만료일이 ${dateText(res.pass.end_date)}로 늘었어요.`
              : '수강을 재개했어요.',
        );
      });
      await reload();
    });
  const restore = () =>
    runRestore(async () => {
      await attempt(async () => {
        await api(`/api/members/${m.id}/pass/restore`, { method: 'POST' });
        notify('수강권을 복원했어요.');
      });
      await reload();
    });
  const remove = () =>
    runDelete(async () => {
      await attempt(async () => {
        await api(`/api/members/${m.id}`, { method: 'DELETE' });
        notify(`${m.name}님 정보를 삭제했어요.`);
        await reload();
      });
    });

  return (
    <>
      <ListItem
        label={
          <HStack gap={2} justify="between" align="start" wrap="wrap">
            <HStack gap={2} align="center" wrap="wrap">
              <Text weight="bold">{m.name}</Text>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {fmtPhone(m.phone)}
              </Text>
            </HStack>
            {m.status.dormant ? <Token label="휴면" color="gray" /> : <PassStatusToken status={m.status} />}
          </HStack>
        }
        description={
          <VStack gap={2}>
            <VStack gap={0}>
              <Text type="supporting" color="secondary">
                {info}
              </Text>
              {m.last_renewal && (
                <Text type="supporting" color="secondary">
                  {`최근 재등록: ${dateText(m.last_renewal.confirmed_at ?? '')} (${m.last_renewal.pass_title})`}
                </Text>
              )}
              {m.memo && (
                <Text type="supporting" color="accent">
                  {m.memo}
                </Text>
              )}
              {m.emergency_contact && (
                <Text type="supporting">
                  {`비상 연락처 ${[m.emergency_relation, fmtPhone(m.emergency_contact)].filter(Boolean).join(' ')}`}
                </Text>
              )}
              {isPending &&
                (m.register_paid_at ? (
                  <Text type="supporting" weight="bold">
                    {`입금 확인 요청 · 입금자명 ${m.register_depositor}`}
                  </Text>
                ) : (
                  m.preferred_product_id && (
                    <Text type="supporting" color="secondary">
                      미입금
                    </Text>
                  )
                ))}
            </VStack>
            <HStack gap={1} wrap="wrap">
              {/* 복원 뒤 「연장」이 「복원」의 DOM 버튼을 이어받아야 포커스가 남는다 */}
              {isPending ? (
                <Button label={`${m.name} 승인`} variant="primary" onClick={() => onPass('REGISTER')}>
                  승인
                </Button>
              ) : isCancelled ? (
                <>
                  <Button
                    label={`${m.name} 복원`}
                    variant="primary"
                    isLoading={restoreBusy}
                    onClick={() => setConfirming('restore')}>
                    복원
                  </Button>
                  <Button label={`${m.name} 연장`} onClick={() => onPass('EXTEND')}>
                    연장
                  </Button>
                </>
              ) : (
                <>
                  <Button label={`${m.name} 연장`} onClick={() => onPass('EXTEND')}>
                    연장
                  </Button>
                  <Button label={`${m.name} ${paused ? '홀딩 해제' : '홀딩'}`} isLoading={holdBusy} onClick={toggleHold}>
                    {paused ? '홀딩 해제' : '홀딩'}
                  </Button>
                </>
              )}
              {/* 좁은 폭에서 더보기만 다음 줄에 남지 않게 메시지와 함께 넘긴다 */}
              <HStack gap={1}>
                <Button label={`${m.name} 메시지`} variant="ghost" onClick={onMessage}>
                  메시지
                </Button>
                <MoreMenu
                  label={`${m.name} 더보기`}
                  isDisabled={deleteBusy}
                  icon={deleteBusy ? <Spinner size="sm" /> : undefined}
                  items={[
                    { label: '수정', onClick: onEdit },
                    ...(isPending || isCancelled ? [] : [{ label: '수강권 취소', onClick: onCancel }]),
                    { label: '삭제', onClick: () => setConfirming('delete') },
                  ]}
                />
              </HStack>
            </HStack>
          </VStack>
        }
      />
      <AlertDialog
        isOpen={confirming === 'restore'}
        onOpenChange={() => setConfirming(undefined)}
        title={`${m.name}님 수강권을 복원할까요?`}
        description={who}
        cancelLabel="닫기"
        actionLabel="복원"
        actionVariant="primary"
        onAction={() => {
          setConfirming(undefined);
          restore();
        }}
      />
      <AlertDialog
        isOpen={confirming === 'delete'}
        onOpenChange={() => setConfirming(undefined)}
        title={`${m.name}님 정보를 삭제할까요?`}
        description={`${refundPending ? '환불이 필요한 재등록 반려가 남아 있어요.' : `${who}.`} 체험에서 이어진 회원이면 그 체험 신청도 함께 지워져요. 같은 분의 다른 체험 신청은 기록 탭에서 지울 수 있어요.`}
        cancelLabel="닫기"
        actionLabel="삭제"
        onAction={() => {
          setConfirming(undefined);
          remove();
        }}
      />
    </>
  );
}
