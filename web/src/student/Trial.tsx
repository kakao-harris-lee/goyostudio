import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { FieldStatus } from '@astryxdesign/core/FieldStatus';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { api, ApiError } from '../lib/api';
import { isMobile, WEEKDAYS, won } from '../lib/format';
import { storeGet, storeSet, studioKey } from '../lib/storage';
import type { Studio, TrialApplication, TrialBooking, TrialSlot } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import {
  ClosedStudioNotice,
  composeMemo,
  ConsentFields,
  CONSENT_MESSAGE,
  errorStatus,
  HealthFields,
  MOBILE_MESSAGE,
  NAME_REQUIRED_MESSAGE,
  PhoneInput,
  withSubject,
} from './formParts';
import type { TrialState } from './savedState';
import { TrialStatus } from './TrialStatus';

const SYMPTOMS = ['허리 통증', '목/어깨 긴장', '무릎 불편', '손목 통증', '임신/출산 회복', '운동 처음'];

const sameSlot = (a: TrialSlot, b: TrialSlot) => a.class_id === b.class_id && a.target_date === b.target_date;
const monthDay = (iso: string) => iso.slice(5).replace('-', '/');

type Props = { studio: Studio; state: TrialState; setState: Dispatch<SetStateAction<TrialState>> };

export function Trial({ studio, state, setState }: Props) {
  const showError = useErrorToast();
  const [slotsFailed, setSlotsFailed] = useState(false);
  const key = studioKey('goyo_trial', studio.code);

  const save = useCallback(
    (result: TrialApplication | null) => {
      setState((prev) => ({ ...prev, result }));
      storeSet(key, result);
    },
    [key, setState],
  );

  // 늦게 온 응답이 그사이 지웠거나 바꾼 신청을 되살리면 안 된다
  const update = useCallback(
    (bookingId: number, next: (current: TrialApplication) => TrialApplication | null) => {
      const saved = storeGet<TrialApplication>(key);
      if (saved?.booking?.id === bookingId) storeSet(key, next(saved));
      setState((prev) =>
        prev.result?.booking.id === bookingId ? { ...prev, result: next(prev.result) } : prev,
      );
    },
    [key, setState],
  );

  const loadSlots = useCallback(async () => {
    try {
      const { slots } = await api<{ slots: TrialSlot[] }>('/api/trials/slots');
      setState((prev) => ({
        ...prev,
        slots,
        slot: (prev.slot && slots.find((s) => sameSlot(s, prev.slot!) && s.remaining > 0)) || null,
      }));
    } catch (e) {
      setSlotsFailed(true);
      showError((e as Error).message);
    }
  }, [setState, showError]);

  const refresh = useCallback(
    async (current: TrialApplication) => {
      try {
        const res = await api<{ booking: TrialBooking }>(`/api/trials/${current.booking.id}/status`, {
          method: 'POST',
          body: JSON.stringify({ phone: current.phone }),
        });
        update(current.booking.id, (now) =>
          // 조회를 보낸 뒤에 입금 보고나 취소가 반영됐으면 이 응답이 더 오래된 값이다
          now.booking.status === current.booking.status &&
          now.booking.payment_status === current.booking.payment_status
            ? { ...now, booking: { ...now.booking, ...res.booking } }
            : now,
        );
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) update(current.booking.id, () => null);
        else showError((e as Error).message);
      }
    },
    [update, showError],
  );

  const [stored] = useState(state.result);
  useEffect(() => {
    loadSlots();
    if (stored) refresh(stored);
  }, [stored, loadSlots, refresh]);

  if (state.result) {
    return (
      <TrialStatus
        key={state.result.booking.id}
        studio={studio}
        result={state.result}
        onChange={update}
        onRefresh={refresh}
        onReset={() => {
          save(null);
          setState((prev) => ({ ...prev, slot: null }));
        }}
      />
    );
  }
  if (!studio.verified) return <ClosedStudioNotice />;

  return (
    <VStack gap={4}>
      <TrialLookup studioCode={studio.code} onFound={save} />
      <TrialForm
        studio={studio}
        state={state}
        setState={setState}
        slotsFailed={slotsFailed}
        onBooked={async (result) => {
          save(result);
          setState((prev) => ({ ...prev, symptoms: [], healthAgreed: false }));
          await loadSlots();
        }}
      />
    </VStack>
  );
}

type LookupProps = { studioCode: string; onFound: (result: TrialApplication) => void };

function TrialLookup({ studioCode, onFound }: LookupProps) {
  const [busy, run] = useBusy(`trial-lookup:${studioCode}`);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');

  const lookup = () => {
    const value = phone.trim();
    if (!isMobile(value)) {
      setError('신청 때 남긴 휴대폰 번호(010-1234-5678)를 입력해 주세요.');
      return;
    }
    run(async () => {
      try {
        const res = await api<TrialApplication>('/api/trials/lookup', {
          method: 'POST',
          body: JSON.stringify({ phone: value }),
        });
        onFound({ ...res, phone: value });
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <Card variant="muted">
      <VStack gap={2}>
        <Text type="supporting">이미 신청하셨나요?</Text>
        <PhoneInput
          label="신청 때 남긴 연락처"
          isLabelHidden
          placeholder="신청 때 남긴 연락처"
          value={phone}
          onChange={(value) => {
            setPhone(value);
            setError('');
          }}
          onEnter={lookup}
          status={errorStatus(error)}
        />
        <Button label="신청 내역 찾기" isLoading={busy} onClick={lookup} />
      </VStack>
    </Card>
  );
}

type FormProps = {
  studio: Studio;
  state: TrialState;
  setState: Dispatch<SetStateAction<TrialState>>;
  slotsFailed: boolean;
  onBooked: (result: TrialApplication) => Promise<void>;
};

type Errors = { name?: string; phone?: string; form?: string };

function TrialForm({ studio, state, setState, slotsFailed, onBooked }: FormProps) {
  const showError = useErrorToast();
  const [busy, run] = useBusy(`trial-book:${studio.code}`);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [memo, setMemo] = useState('');
  const [consent, setConsent] = useState({ privacy: false, liability: false });
  const [errors, setErrors] = useState<Errors>({});
  const { slots, date, slot: selected, symptoms, healthAgreed } = state;

  const clear = (field?: keyof Errors) => setErrors((prev) => ({ ...prev, ...(field && { [field]: '' }), form: '' }));
  const pick = (patch: Partial<TrialState>) => {
    setErrors({});
    setState((prev) => ({ ...prev, ...patch }));
  };
  const selectDate = (next: string) => pick({ date: next, slot: selected?.target_date === next ? selected : null });

  const dates = [...new Map(slots?.map((s) => [s.target_date, s.weekday]))];
  const daySlots = slots?.filter((s) => s.target_date === date) ?? [];
  const distance = (s: TrialSlot) => Math.abs(Date.parse(s.target_date) - Date.parse(date!));
  const nearest =
    daySlots.length > 0 && daySlots.every((s) => s.remaining <= 0)
      ? slots!
          .filter((s) => s.remaining > 0)
          .sort((a, b) => distance(a) - distance(b) || a.target_date.localeCompare(b.target_date))[0]
      : undefined;

  const submit = () => {
    const trimmed = { name: name.trim(), phone: phone.trim() };
    const problems: Errors = {
      name: trimmed.name ? '' : NAME_REQUIRED_MESSAGE,
      phone: isMobile(trimmed.phone) ? '' : MOBILE_MESSAGE,
      form: !selected
        ? '날짜와 수업을 먼저 골라 주세요.'
        : consent.privacy && consent.liability
          ? ''
          : CONSENT_MESSAGE,
    };
    setErrors(problems);
    if (!selected || problems.name || problems.phone || problems.form) return;
    run(async () => {
      try {
        const res = await api<Omit<TrialApplication, 'phone'>>('/api/trials', {
          method: 'POST',
          body: JSON.stringify({
            class_id: selected.class_id,
            target_date: selected.target_date,
            ...trimmed,
            memo: composeMemo(symptoms, memo),
            health_agreed: healthAgreed,
            privacy_agreed: consent.privacy,
            liability_agreed: consent.liability,
          }),
        });
        await onBooked({ ...res, phone: trimmed.phone });
      } catch (e) {
        if (e instanceof ApiError && e.status === 400) setErrors({ form: e.message });
        else showError((e as Error).message);
      }
    });
  };

  return (
    <Card>
      <VStack gap={4}>
        <VStack gap={1}>
          <Text type="supporting" weight="bold" color="accent">
            {studio.name} · 1회 체험 신청
          </Text>
          <Heading level={1}>수업을 먼저 경험해 보세요</Heading>
          <Text type="supporting" color="secondary">
            날짜와 수업을 고르면 다음 화면에서 송금 안내를 바로 볼 수 있어요.
          </Text>
        </VStack>
        {!slots ? (
          !slotsFailed && <Spinner />
        ) : dates.length === 0 ? (
          <Text color="secondary">현재 열린 체험 수업이 없어요.</Text>
        ) : (
          <VStack gap={4}>
            <VStack gap={2}>
              <Text weight="semibold">날짜 *</Text>
              <Grid columns={{ minWidth: 104, max: 3 }} gap={2}>
                {dates.map(([day, weekday]) => (
                  <ToggleButton
                    key={day}
                    label={`${monthDay(day)} (${WEEKDAYS[weekday]})`}
                    isPressed={date === day}
                    onPressedChange={() => selectDate(day)}
                  />
                ))}
              </Grid>
            </VStack>
            <VStack gap={2}>
              <Text weight="semibold">수업 *</Text>
              {daySlots.length === 0 && (
                <Text color="secondary">날짜를 먼저 골라 주세요. 그날 체험할 수 있는 수업이 나와요.</Text>
              )}
              {daySlots.map((s) => {
                const full = s.remaining <= 0;
                return (
                  <SelectableCard
                    key={s.class_id}
                    label={`${s.start_time} · ${s.title}`}
                    padding={3}
                    isSelected={!!selected && sameSlot(selected, s)}
                    isDisabled={full}
                    // 하나만 고르는 목록이라, Astryx 0.7.33부터 카드 앞에 그리는 체크박스는 끈다
                    renderIndicator={() => null}
                    onChange={() => pick({ slot: s })}
                  >
                    <HStack justify="between" align="center" gap={2}>
                      <VStack>
                        <Text>
                          <Text weight="bold">{s.start_time}</Text> · {s.title}
                        </Text>
                        <Text type="supporting" color="secondary">
                          체험비 {won(s.trial_price)} · {s.duration_min}분
                        </Text>
                      </VStack>
                      <Token
                        label={full ? '마감' : `잔여 ${s.remaining}/${s.capacity}`}
                        color={full ? 'red' : 'green'}
                      />
                    </HStack>
                  </SelectableCard>
                );
              })}
              {nearest && (
                <Button
                  label={`${monthDay(nearest.target_date)}(${WEEKDAYS[nearest.weekday]})에는 자리가 있어요`}
                  onClick={() => selectDate(nearest.target_date)}
                />
              )}
            </VStack>
          </VStack>
        )}
        <TextInput
          label="이름 *"
          placeholder="예: 김체험"
          value={name}
          onChange={(value) => {
            setName(value.slice(0, 30));
            clear('name');
          }}
          status={errorStatus(errors.name)}
        />
        <PhoneInput
          label="연락처 *"
          placeholder="010-0000-0000"
          value={phone}
          onChange={(value) => {
            setPhone(value);
            clear('phone');
          }}
          status={errorStatus(errors.phone)}
        />
        <HealthFields
          agreed={healthAgreed}
          onAgreedChange={(agreed) => {
            pick({ healthAgreed: agreed, ...(!agreed && { symptoms: [] }) });
            if (!agreed) setMemo('');
          }}
          label="주의 부위 / 경험 여부"
          options={SYMPTOMS}
          symptoms={symptoms}
          onSymptomsChange={(next) => pick({ symptoms: next })}
          placeholder="궁금한 점이나 몸 상태를 적어 주세요."
          memo={memo}
          onMemoChange={(value) => {
            setMemo(value);
            clear();
          }}
        />
        <ConsentFields
          privacyLabel="[필수] 체험 예약 및 안내를 위한 개인정보 수집·이용 동의"
          privacySummary={`${withSubject(studio.name)} 이름·연락처·신청한 수업·입금자명을 체험 예약과 안내에 쓰고, 체험일부터 1년 뒤에 지워요. 결제 이력은 결제일부터 1년 보관하고, 본 등록으로 이어지면 회원 정보로 남아요. 만 14세 이상만 이용할 수 있어요.`}
          value={consent}
          onChange={(value) => {
            setConsent(value);
            clear();
          }}
        />
        <VStack gap={2}>
          {errors.form && <FieldStatus type="error" message={errors.form} variant="detached" />}
          <Button label="신청하고 입금 안내 보기" variant="primary" size="lg" isLoading={busy} onClick={submit} />
        </VStack>
      </VStack>
    </Card>
  );
}
