import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { api, ApiError } from '../lib/api';
import { navigate, openLogin, showHome } from '../lib/route';
import { storeGet, storeSet, studioKey } from '../lib/storage';
import type { Candidate, CheckinResult, ClassSelection, ClassSlot, Product, Studio, TrialCheckin } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { ContactButtons } from '../shared/ContactButtons';
import { CarryNotice } from '../shared/PassStatus';
import { RenewalSection } from './RenewalSection';

export type CheckinState = {
  pin: string;
  debugTime: string;
  result: (CheckinResult & { seq: number }) | null;
  selection: ClassSelection | null;
  trial: TrialCheckin | null;
  isChangingClass: boolean;
};

export const EMPTY_CHECKIN: CheckinState = {
  pin: '',
  debugTime: '',
  result: null,
  selection: null,
  trial: null,
  isChangingClass: false,
};

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'];
const DEMO_MEMBERS = [
  ['1234', '횟수'],
  ['5678', '임박'],
  ['9012', '만료'],
  ['2468', '주 2회'],
  ['7777', '자유'],
  ['3456', '홀딩'],
];
const DEMO_TIMES = [
  ['', '현재'],
  ['06:50', '06:50 새벽'],
  ['07:55', '07:55 다시 출석'],
  ['09:50', '09:50 이어지는 수업'],
  ['19:10', '19:10 저녁'],
];

function resultBadge(result: CheckinResult) {
  if (result.check_status === 'NORMAL') return { label: '출석 완료', color: 'green' } as const;
  if (result.check_status === 'EXPIRING') return { label: '출석 완료 · 만료 임박', color: 'yellow' } as const;
  if (result.check_status === 'DUPLICATE_SLOT') return { label: '이미 출석한 수업', color: 'blue' } as const;
  const label = result.member.status.state === 'CANCELLED' ? '수강권 취소' : '출석 기록됨 · 확인 필요';
  return { label, color: 'red' } as const;
}

const classLabel = (c: ClassSlot) => `${c.start_time} ${c.title}`;

const SEAL_SIZE = 'calc(var(--size-element-lg) + var(--spacing-5))';

const seal = (
  <Card variant="seal" padding={0} width={SEAL_SIZE} height={SEAL_SIZE}>
    <Center height="100%">
      <Icon icon="check" color="success" size="lg" />
    </Center>
  </Card>
);

type Props = {
  studio: Studio;
  products: Product[];
  isInstructor: boolean;
  state: CheckinState;
  setState: Dispatch<SetStateAction<CheckinState>>;
};

export function Qr({ studio, products, isInstructor, state, setState }: Props) {
  const toast = useToast();
  const showError = useErrorToast();
  const [busy, run] = useBusy(`checkin:${studio.code}`);
  const [candidates, setCandidates] = useState<{ last4: string; list: Candidate[] } | null>(null);
  const { pin, debugTime, result, selection, trial, isChangingClass } = state;
  const savedKey = studioKey('goyo_last_member', studio.code);
  const saved = storeGet<{ id: number; name: string; last4: string }>(savedKey);
  const update = (patch: Partial<CheckinState>) => setState((prev) => ({ ...prev, ...patch }));

  const checkin = async (last4: string, memberId: number, opts: object = {}) => {
    const savedId = () => storeGet<{ id: number }>(savedKey)?.id;
    const savedIdAtRequest = savedId();
    try {
      const res = await api<CheckinResult | ClassSelection>('/api/checkin', {
        method: 'POST',
        body: JSON.stringify({
          phone_last4: last4,
          member_id: memberId,
          ...opts,
          ...(studio.is_demo && debugTime ? { debug_time: debugTime } : {}),
        }),
      });
      setCandidates(null);
      if (res.status === 'NEED_CLASS_SELECTION') {
        update({ pin: '', trial: null, selection: res, result: null });
        return;
      }
      update({ pin: '', trial: null, selection: null, result: { ...res, seq: Date.now() }, isChangingClass: false });
      // 응답을 기다리는 동안 저장된 회원이 지워지거나 바뀌었으면 덮어쓰지 않는다
      if (savedId() === savedIdAtRequest) {
        storeSet(savedKey, { id: res.member.id, name: res.member.name, last4: res.member.phone_last4 });
      }
    } catch (e) {
      update({ pin: '' });
      showError((e as Error).message);
      if (e instanceof ApiError && e.status === 404 && savedId() === memberId) storeSet(savedKey, null);
    }
  };

  const lookup = (last4: string) =>
    run(async () => {
      try {
        const { candidates: list } = await api<{ candidates: Candidate[] }>('/api/pass/lookup', {
          method: 'POST',
          body: JSON.stringify({ phone_last4: last4, include_trials: true }),
        });
        const savedNow = storeGet<{ id: number }>(savedKey);
        if (list.length === 1 && list[0].kind === 'member' && savedNow?.id === list[0].id) {
          await checkin(last4, savedNow.id);
          return;
        }
        update({ pin: '', result: null, selection: null, trial: null, isChangingClass: false });
        setCandidates({ last4, list });
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          update({ pin: '', result: null, selection: null, trial: null });
          setCandidates({ last4, list: [] });
        } else {
          update({ pin: '' });
          showError((e as Error).message);
        }
      }
    });

  const pick = (candidate: Candidate, last4: string) =>
    run(async () => {
      if (candidate.kind === 'member') return checkin(last4, candidate.id);
      try {
        const res = await api<TrialCheckin>('/api/checkin/trial', {
          method: 'POST',
          body: JSON.stringify({ trial_id: candidate.id, phone_last4: last4 }),
        });
        update({ pin: '', trial: res, result: null, selection: null });
      } catch (e) {
        update({ pin: '' });
        showError((e as Error).message);
      }
      setCandidates(null);
    });

  const changeClass = (current: CheckinResult, classId: number | null) =>
    run(async () => {
      try {
        const res = await api<{ matched_class: ClassSlot | null }>(`/api/attendance/${current.log_id}/class`, {
          method: 'POST',
          body: JSON.stringify({
            class_id: classId,
            member_id: current.member.id,
            phone_last4: current.member.phone_last4,
          }),
        });
        setState((prev) => ({
          ...prev,
          result: prev.result && { ...prev.result, matched_class: res.matched_class },
          isChangingClass: false,
        }));
        toast({ body: '수업을 바꿨어요.' });
      } catch (e) {
        showError((e as Error).message);
      }
    });

  const pressKey = (key: string) => {
    if (key === 'C') return update({ pin: '' });
    if (key === '⌫') return update({ pin: pin.slice(0, -1) });
    if (pin.length >= 4) return;
    const next = pin + key;
    update({ pin: next });
    if (next.length === 4) lookup(next);
  };

  const retype = () => setCandidates(null);
  const forget = () => {
    storeSet(savedKey, null);
    setCandidates(null);
    update({ pin: '', result: null, selection: null, trial: null, isChangingClass: false });
  };
  const badge = result && resultBadge(result);
  const canRenew =
    !!result &&
    (result.check_status === 'EXPIRING' || result.check_status === 'OVERDUE_VISIT') &&
    !result.member.pending_renewal;

  return (
    <VStack gap={4}>
      {selection && (
        <Card>
          <VStack gap={4}>
            <VStack gap={2}>
              <HStack>
                <Token label={selection.reason === 'OVERLAP' ? '이어지는 수업 시간' : '수업 선택'} color="blue" />
              </HStack>
              <Heading level={3} accessibilityLevel={1}>
                {selection.member.name}님, {selection.message}
              </Heading>
              <Text type="supporting" color="secondary">
                기준 시각: {selection.check_time}
              </Text>
            </VStack>
            <VStack gap={2}>
              {selection.candidates.map((c) => (
                <Button
                  key={c.id}
                  label={classLabel(c)}
                  size="lg"
                  isDisabled={busy}
                  endContent={<Text type="supporting">{c.duration_min}분</Text>}
                  onClick={() =>
                    run(() =>
                      checkin(selection.member.phone_last4, selection.member.id, {
                        class_id: c.id,
                        class_id_explicit: true,
                      }),
                    )
                  }
                />
              ))}
              <Button
                label="시간표에 없는 수업으로 출석"
                variant="ghost"
                isDisabled={busy}
                onClick={() =>
                  run(() =>
                    checkin(selection.member.phone_last4, selection.member.id, {
                      class_id: null,
                      class_id_explicit: true,
                    }),
                  )
                }
              />
            </VStack>
          </VStack>
        </Card>
      )}

      {result && badge && (
        <VStack gap={4}>
          <VStack gap={2} hAlign="center">
            {(result.check_status === 'NORMAL' || result.check_status === 'EXPIRING') && seal}
            <Token label={badge.label} color={badge.color} />
            <Heading level={1} justify="center">
              {result.member.name}님
            </Heading>
            <Text color="secondary">
              {result.matched_class ? classLabel(result.matched_class) : '자율/기타 수업'}
            </Text>
            <Text color="secondary" justify="center">
              {result.message}
            </Text>
          </VStack>
          {result.check_status === 'OVERDUE_VISIT' && <ContactButtons phone={studio.phone} />}
          <CarryNotice status={result.member.status} />
          {result.log_id && result.today_classes.length > 0 ? (
            isChangingClass ? (
              <Card variant="muted">
                <VStack gap={2}>
                  <Text type="supporting">다른 수업으로 변경하기</Text>
                  <HStack gap={2} wrap="wrap">
                    {result.today_classes.map((c) => {
                      const isCurrent = result.matched_class?.id === c.id;
                      return (
                        <Button
                          key={c.id}
                          label={classLabel(c)}
                          variant={isCurrent ? 'secondary' : 'ghost'}
                          aria-current={isCurrent || undefined}
                          isDisabled={busy}
                          onClick={() => changeClass(result, c.id)}
                        />
                      );
                    })}
                    <Button
                      label="자율/기타"
                      variant={result.matched_class ? 'ghost' : 'secondary'}
                      aria-current={!result.matched_class || undefined}
                      isDisabled={busy}
                      onClick={() => changeClass(result, null)}
                    />
                  </HStack>
                </VStack>
              </Card>
            ) : (
              <HStack>
                <Button label="다른 수업으로 변경" variant="ghost" onClick={() => update({ isChangingClass: true })} />
              </HStack>
            )
          ) : null}
          <RenewalSection
            key={result.seq}
            studio={studio}
            member={result.member}
            products={products}
            canRenew={canRenew}
            triggerClassName="pinned-action"
            onChange={(member) =>
              setState((prev) =>
                prev.result?.member.id === member.id ? { ...prev, result: { ...prev.result, member } } : prev,
              )
            }
          />
          <VStack className={canRenew ? undefined : 'pinned-action'}>
            <Button
              label="닫기"
              variant={canRenew ? 'ghost' : 'primary'}
              size="lg"
              onClick={() => update({ result: null, isChangingClass: false })}
            />
          </VStack>
        </VStack>
      )}

      {trial && (
        <VStack gap={4}>
          <VStack gap={2} hAlign="center">
            {seal}
            <Token label={trial.already ? '이미 체험 출석했어요' : '체험 출석 완료'} color="green" />
            <Heading level={1} justify="center">
              {trial.trial.name}님
            </Heading>
            <Text color="secondary">
              {trial.trial.start_time} {trial.trial.class_title}
            </Text>
          </VStack>
          <VStack className="pinned-action">
            <Button
              label="이어서 등록 카드 작성"
              variant="primary"
              size="lg"
              onClick={() => {
                update({ trial: null });
                navigate({ mode: 'register' });
              }}
            />
          </VStack>
          <Button label="닫기" variant="ghost" size="lg" onClick={() => update({ trial: null })} />
        </VStack>
      )}

      {saved && (
        <Card>
          <HStack justify="between" align="center" gap={2}>
            <VStack gap={1}>
              <Text type="supporting" color="secondary">
                최근 출석
              </Text>
              <Text weight="bold">{saved.name}님으로 바로 출석</Text>
              <HStack>
                <Button label="다른 사람이에요" variant="ghost" isDisabled={busy} onClick={forget} />
              </HStack>
            </VStack>
            <Button
              label="바로 출석"
              variant={result || selection || trial || candidates ? 'secondary' : 'primary'}
              size="lg"
              isDisabled={busy}
              onClick={() => run(() => checkin(saved.last4, saved.id))}
            />
          </HStack>
        </Card>
      )}

      {candidates ? (
        <Card>
          {candidates.list.length === 0 ? (
            <VStack gap={4}>
              <VStack gap={2}>
                <Heading level={3} accessibilityLevel={1}>이 번호로 등록된 회원을 찾지 못했어요</Heading>
                <Text type="supporting">처음 오셨다면 체험이나 등록 카드로 시작할 수 있어요.</Text>
              </VStack>
              <HStack gap={2} wrap="wrap">
                <Button label="1회 체험 신청" variant="primary" onClick={() => navigate({ mode: 'trial' })} />
                <Button label="등록 카드 작성" onClick={() => navigate({ mode: 'register' })} />
                <Button label="다시 입력" variant="ghost" onClick={retype} />
              </HStack>
            </VStack>
          ) : candidates.list.length === 1 ? (
            <VStack gap={4}>
              <HStack gap={2} align="center" wrap="wrap">
                <Heading level={3} accessibilityLevel={1}>{candidates.list[0].name}님 맞으세요?</Heading>
                {candidates.list[0].kind === 'trial' && <Token label="체험" color="blue" />}
              </HStack>
              <VStack gap={2}>
                <Button
                  label="출석하기"
                  variant="primary"
                  size="lg"
                  isLoading={busy}
                  onClick={() => pick(candidates.list[0], candidates.last4)}
                />
                <Button label="다시 입력" variant="ghost" isDisabled={busy} onClick={retype} />
              </VStack>
            </VStack>
          ) : (
            <VStack gap={4}>
              <Heading level={3} accessibilityLevel={1}>이름을 골라 주세요</Heading>
              <HStack gap={2} wrap="wrap">
                {candidates.list.map((c) => (
                  <Button
                    key={`${c.kind}-${c.id}`}
                    label={c.kind === 'trial' ? `${c.name} · 체험` : c.name}
                    size="lg"
                    isDisabled={busy}
                    onClick={() => pick(c, candidates.last4)}
                  />
                ))}
              </HStack>
              <HStack>
                <Button label="다시 입력" variant="ghost" isDisabled={busy} onClick={retype} />
              </HStack>
            </VStack>
          )}
        </Card>
      ) : (
        <Card variant="transparent" padding={0}>
          <VStack gap={4}>
            <VStack gap={1} hAlign="center">
              <Text type="supporting" weight="bold" color="accent">
                {studio.name} · QR 출석
              </Text>
              <Heading level={result || selection || trial ? 2 : 1}>전화번호 뒤 4자리</Heading>
              <Text type="supporting" color="secondary">
                앱 설치 없이, 수업 전후에 출석해요
              </Text>
              <Text size="3xl" weight="bold" hasTabularNumbers>
                {pin.padEnd(4, '•').split('').join(' ')}
              </Text>
            </VStack>
            <Grid columns={3} gap={2}>
              {KEYS.map((key) => (
                <Button key={key} label={key} size="lg" isDisabled={busy} onClick={() => pressKey(key)} />
              ))}
            </Grid>
            {studio.is_demo && (
              <Card variant="muted">
                <VStack gap={2} hAlign="center">
                  <Text type="supporting">데모 회원 (누르면 바로 찾아요)</Text>
                  <HStack gap={2} wrap="wrap" justify="center">
                    {DEMO_MEMBERS.map(([last4, label]) => (
                      <Button key={last4} label={`${last4} ${label}`} isDisabled={busy} onClick={() => lookup(last4)} />
                    ))}
                  </HStack>
                  <Text type="supporting">데모 시각 (시간에 맞는 수업이 골라져요)</Text>
                  <HStack gap={2} wrap="wrap" justify="center">
                    {DEMO_TIMES.map(([value, label]) => (
                      <ToggleButton
                        key={label}
                        label={label}
                        isPressed={debugTime === value}
                        onPressedChange={() => update({ debugTime: value })}
                      />
                    ))}
                  </HStack>
                </VStack>
              </Card>
            )}
          </VStack>
        </Card>
      )}

      <Card variant="transparent" padding={0}>
        <VStack gap={2} hAlign="center">
          <Text weight="bold">처음 오셨나요?</Text>
          <HStack gap={2} wrap="wrap" justify="center">
            <Button label="1회 체험 신청" onClick={() => navigate({ mode: 'trial' })} />
            <Button label="등록 카드 작성" onClick={() => navigate({ mode: 'register' })} />
            <Button label="다른 스튜디오 선택" variant="ghost" onClick={showHome} />
            <Button label="시간표 · 소개" variant="ghost" onClick={() => navigate({ mode: 'about' })} />
            <Button label="내 수강권" variant="ghost" onClick={() => navigate({ mode: 'pass' })} />
            {!isInstructor && (
              <Button label="운영자 로그인" variant="ghost" onClick={openLogin} />
            )}
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}
