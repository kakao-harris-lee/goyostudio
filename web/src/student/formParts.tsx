import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { FieldStatus } from '@astryxdesign/core/FieldStatus';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useState, type ComponentProps } from 'react';
import { ApiError } from '../lib/api';
import { fmtPhone } from '../lib/format';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';

export const CONSENT_MESSAGE = '필수 동의 항목에 모두 체크해 주세요.';
export const NAME_REQUIRED_MESSAGE = '이름을 입력해 주세요.';
export const MOBILE_MESSAGE = '휴대폰 번호(010-1234-5678)로 입력해 주세요.';

export const errorStatus = (message?: string) => (message ? ({ type: 'error', message } as const) : undefined);

export function withSubject(word: string) {
  const last = word.slice(-1);
  const hasBatchim = /[013678]/.test(last) || (last >= '가' && last <= '힣' && (last.charCodeAt(0) - 0xac00) % 28 > 0);
  return word + (hasBatchim ? '이' : '가');
}

export function ClosedStudioNotice() {
  return <Banner status="info" title="스튜디오 확인이 끝난 뒤에 신청할 수 있어요. 운영자에게 직접 문의해 주세요." />;
}

type PhoneProps = Omit<ComponentProps<typeof TextInput>, 'type' | 'inputMode' | 'onChange'> & {
  onChange: (value: string) => void;
};

export function PhoneInput({ onChange, ...props }: PhoneProps) {
  return (
    <TextInput
      {...props}
      type="tel"
      inputMode="numeric"
      onChange={(value, e) => {
        if ((e.nativeEvent as InputEvent).isComposing) return onChange(value);
        const input = e.target;
        const next = fmtPhone(value);
        if (next !== value) {
          const digitsBefore = value.slice(0, input.selectionStart ?? value.length).replace(/\D/g, '').length;
          let pos = 0;
          for (let seen = 0; pos < next.length && seen < digitsBefore; ) if (/\d/.test(next[pos++])) seen++;
          // 상태를 거치기 전에 DOM을 먼저 맞춰 두어야 다시 그려질 때 커서가 끝으로 밀리지 않는다
          input.value = next;
          input.setSelectionRange(pos, pos);
        }
        onChange(next);
      }}
    />
  );
}

type HealthProps = {
  agreed: boolean;
  onAgreedChange: (agreed: boolean) => void;
  label: string;
  options: string[];
  symptoms: string[];
  onSymptomsChange: (symptoms: string[]) => void;
  placeholder: string;
  memo: string;
  onMemoChange: (memo: string) => void;
};

export function HealthFields(props: HealthProps) {
  return (
    <VStack gap={2}>
      <CheckboxInput
        label="[선택] 건강 정보 수집·이용 동의"
        description="불편한 부위, 임신·출산, 수술 이력을 수업 중 안전을 위해 스튜디오 운영자가 참고해요. 동의하지 않아도 신청할 수 있어요."
        value={props.agreed}
        onChange={props.onAgreedChange}
      />
      <CheckboxList
        label={props.label}
        value={props.symptoms}
        onChange={props.onSymptomsChange}
        density="compact"
        isDisabled={!props.agreed}
      >
        {props.options.map((option) => (
          <CheckboxListItem key={option} value={option} label={option} />
        ))}
      </CheckboxList>
      {/* 240자는 증상 문구(최대 약 60자)와 합쳐서 서버 상한 300자 안에 든다 */}
      <TextArea
        label={props.placeholder}
        isLabelHidden
        placeholder={props.placeholder}
        rows={2}
        htmlMaxLength={240}
        isDisabled={!props.agreed}
        value={props.memo}
        onChange={props.onMemoChange}
      />
    </VStack>
  );
}

export const composeMemo = (symptoms: string[], memo: string) =>
  [symptoms.length ? `[통증/주의] ${symptoms.join(', ')}` : '', memo.trim()].filter(Boolean).join(' / ');

export type Consent = { privacy: boolean; liability: boolean };

type ConsentProps = {
  privacyLabel: string;
  privacySummary: string;
  value: Consent;
  onChange: (value: Consent) => void;
};

export function ConsentFields({ privacyLabel, privacySummary, value, onChange }: ConsentProps) {
  return (
    <VStack gap={2}>
      <CheckboxInput
        label={privacyLabel}
        description={privacySummary}
        value={value.privacy}
        onChange={(privacy) => onChange({ ...value, privacy })}
      />
      <HStack>
        <Link href="/privacy" target="_blank" type="supporting" hasUnderline>
          자세히 보기
        </Link>
      </HStack>
      <CheckboxInput
        label="[필수] 수업 중 통증/어지러움 시 즉시 알리는 등 안전 유의사항 동의"
        value={value.liability}
        onChange={(liability) => onChange({ ...value, liability })}
      />
    </VStack>
  );
}

type DepositorProps = {
  busyKey: string;
  defaultName: string;
  onSubmit: (depositorName: string) => Promise<void>;
};

export function DepositorForm({ busyKey, defaultName, onSubmit }: DepositorProps) {
  const showError = useErrorToast();
  const [busy, run] = useBusy(busyKey);
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState('');

  const submit = () =>
    run(async () => {
      setError('');
      try {
        await onSubmit(name.trim());
      } catch (e) {
        if (e instanceof ApiError && e.status === 400) setError(e.message);
        else showError((e as Error).message);
      }
    });

  return (
    <VStack gap={2}>
      <TextInput
        label="입금자명 (신청자명과 다를 때만 수정)"
        value={name}
        onChange={(value) => {
          setName(value.slice(0, 30));
          setError('');
        }}
      />
      {error && <FieldStatus type="error" message={error} variant="detached" />}
      <Button label="입금 완료했어요" variant="primary" size="lg" isLoading={busy} onClick={submit} />
    </VStack>
  );
}
