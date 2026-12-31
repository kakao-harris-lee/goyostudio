import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { dateText } from '../lib/format';
import { navigate } from '../lib/route';
import { storeGet, storeSet, studioKey } from '../lib/storage';
import type { Candidate, Member, Product, Studio } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { ContactButtons } from '../shared/ContactButtons';
import { CarryNotice, PassStatusToken } from '../shared/PassStatus';
import { RenewalSection } from './RenewalSection';

type Props = { studio: Studio; products: Product[] };

const lookup = <T,>(body: object) => api<T>('/api/pass/lookup', { method: 'POST', body: JSON.stringify(body) });

export function Pass({ studio, products }: Props) {
  const showError = useErrorToast();
  const [busy, run] = useBusy(`pass-lookup:${studio.code}`);
  const savedKey = studioKey('goyo_last_member', studio.code);
  const [isLoading, setLoading] = useState(() => !!storeGet(savedKey));
  const [member, setMember] = useState<Member | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [last4, setLast4] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const saved = storeGet<{ id: number; last4: string }>(savedKey);
    if (!saved) return;
    let stale = false;
    lookup<{ member: Member }>({ phone_last4: saved.last4, member_id: saved.id }).then(
      (res) => {
        if (stale) return;
        setMember(res.member);
        setLoading(false);
      },
      (e: Error) => {
        if (stale) return;
        if (e instanceof ApiError && e.status === 404) storeSet(savedKey, null);
        else showError(e.message);
        setLoading(false);
      },
    );
    return () => {
      stale = true;
    };
  }, [savedKey, showError]);

  const submitLast4 = () => {
    if (!/^[0-9]{4}$/.test(last4)) {
      setError('연락처 뒤 4자리를 숫자로 입력해 주세요.');
      return;
    }
    setError('');
    run(async () => {
      try {
        setCandidates((await lookup<{ candidates: Candidate[] }>({ phone_last4: last4 })).candidates);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  const choose = (memberId: number) =>
    run(async () => {
      try {
        const res = await lookup<{ member: Member }>({ phone_last4: last4, member_id: memberId });
        setMember(res.member);
        setCandidates(null);
        storeSet(savedKey, { id: res.member.id, name: res.member.name, last4: res.member.phone_last4 });
      } catch (e) {
        showError((e as Error).message);
      }
    });

  const retype = () => {
    setCandidates(null);
    setLast4('');
  };

  const forget = () => {
    storeSet(savedKey, null);
    setMember(null);
    retype();
  };

  const toCheckin = <Button label="출석하러 가기" onClick={() => navigate({ mode: 'qr' })} />;

  if (isLoading) {
    return (
      <Center>
        <Spinner />
      </Center>
    );
  }

  if (member) {
    const { status } = member;
    const pending = status.state === 'PENDING';
    const cancelled = status.state === 'CANCELLED';
    const pausedAt = status.paused_at;
    return (
      <Card>
        <VStack gap={4}>
          <VStack gap={2}>
            <HStack justify="between" align="center">
              <PassStatusToken status={status} />
              <Text type="supporting" color="secondary">
                {member.pass?.title}
              </Text>
            </HStack>
            <Heading level={1}>{member.name}님</Heading>
          </VStack>
          {pending ? (
            <Text color="secondary">등록 카드를 확인하고 있어요. 승인되면 바로 출석할 수 있어요.</Text>
          ) : cancelled ? (
            <Card variant="muted">
              <VStack gap={2}>
                <Text>수강권이 취소됐어요. {studio.instructor_name}께 문의해 주세요.</Text>
                <ContactButtons
                  phone={studio.phone}
                  smsBody={`[${member.name}] 수강권 취소 건으로 문의드려요.`}
                  smsLabel="문자 문의"
                />
              </VStack>
            </Card>
          ) : (
            <VStack gap={2}>
              <VStack gap={1}>
                <Text color="secondary">이용 현황</Text>
                <Text size="3xl" weight="bold" hasTabularNumbers>
                  {status.remain_text}
                </Text>
              </VStack>
              <HStack justify="between">
                <Text color="secondary">만료일</Text>
                <Text weight="bold" hasTabularNumbers>
                  {dateText(status.end_date)}
                </Text>
              </HStack>
              {status.closure_extended && (
                <Text type="supporting" color="secondary">
                  {`${dateText(status.closure_extended)} 휴강으로 만료일이 하루 늘었어요.`}
                </Text>
              )}
            </VStack>
          )}
          <CarryNotice status={status} />
          <RenewalSection
            studio={studio}
            member={member}
            products={products}
            canRenew={!pending}
            onChange={(next) => setMember((prev) => (prev?.id === next.id ? next : prev))}
          />
          {!pending && !cancelled && (studio.hold_guide || pausedAt) ? (
            <Card variant="muted">
              <VStack gap={2}>
                <Text weight="bold">홀딩 안내</Text>
                {pausedAt && (
                  <Text>
                    {dateText(pausedAt)}부터 홀딩 중 · 해제하면 쉰 날만큼 만료일이 늘어나요
                  </Text>
                )}
                {studio.hold_guide && <Text type="supporting">{studio.hold_guide}</Text>}
                <ContactButtons
                  phone={studio.phone}
                  smsBody={`[${member.name}] 홀딩 문의드려요. 기간: `}
                  smsLabel="홀딩 문의하기"
                />
              </VStack>
            </Card>
          ) : cancelled ? null : (
            <ContactButtons phone={studio.phone} />
          )}
          <HStack gap={2} wrap="wrap" justify="between">
            <Button label="다른 사람이에요" variant="ghost" onClick={forget} />
            {toCheckin}
          </HStack>
        </VStack>
      </Card>
    );
  }

  if (candidates) {
    return (
      <Card>
        {candidates.length === 1 ? (
          <VStack gap={4}>
            <Heading level={1}>{candidates[0].name}님 맞으세요?</Heading>
            <VStack gap={2}>
              <Button
                label="맞아요"
                variant="primary"
                size="lg"
                isLoading={busy}
                onClick={() => choose(candidates[0].id)}
              />
              <Button label="아니에요" variant="ghost" isDisabled={busy} onClick={retype} />
            </VStack>
          </VStack>
        ) : (
          <VStack gap={4}>
            <Heading level={1}>이름을 골라 주세요</Heading>
            <HStack gap={2} wrap="wrap">
              {candidates.map((c) => (
                <Button key={c.id} label={c.name} size="lg" isDisabled={busy} onClick={() => choose(c.id)} />
              ))}
            </HStack>
            <HStack>
              <Button label="다시 입력" variant="ghost" isDisabled={busy} onClick={retype} />
            </HStack>
          </VStack>
        )}
      </Card>
    );
  }

  return (
    <Card>
      <VStack gap={4}>
        <Text weight="bold" color="accent">
          {studio.name} · 내 수강권
        </Text>
        <TextInput
          label="연락처 뒤 4자리"
          inputMode="numeric"
          size="lg"
          placeholder="1234"
          value={last4}
          onChange={(value) => {
            setLast4(value.slice(0, 4).replace(/\D/g, ''));
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submitLast4();
          }}
          status={error ? { type: 'error', message: error } : undefined}
        />
        <VStack gap={2}>
          <Button label="내 수강권 보기" variant="primary" size="lg" isLoading={busy} onClick={submitLast4} />
          <Button label="출석하러 가기" variant="ghost" onClick={() => navigate({ mode: 'qr' })} />
        </VStack>
      </VStack>
    </Card>
  );
}
