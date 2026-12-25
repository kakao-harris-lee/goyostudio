import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { FieldStatus } from '@astryxdesign/core/FieldStatus';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { api, ApiError } from '../lib/api';
import { fmtPhone, isMobile, isPhone, won } from '../lib/format';
import { navigate } from '../lib/route';
import { storeGet, storeSet, studioKey } from '../lib/storage';
import type { PaymentInfo, Product, Registration, Studio, TrialApplication } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { ContactButtons } from '../shared/ContactButtons';
import { PaymentGuide } from '../shared/PaymentGuide';
import {
  ClosedStudioNotice,
  composeMemo,
  ConsentFields,
  CONSENT_MESSAGE,
  DepositorForm,
  errorStatus,
  HealthFields,
  MOBILE_MESSAGE,
  NAME_REQUIRED_MESSAGE,
  PhoneInput,
  withSubject,
} from './formParts';
import type { RegisterState } from './savedState';

const SYMPTOMS = ['허리 통증', '목/어깨 긴장', '무릎 불편', '손목 통증', '임신/출산 회복', '최근 수술 이력'];

type Props = {
  studio: Studio;
  products: Product[];
  trial: TrialApplication | null;
  onRegistered: () => void;
  state: RegisterState;
  setState: Dispatch<SetStateAction<RegisterState>>;
};

export function Register(props: Props) {
  const { studio, state, setState } = props;
  if (state.submitted) {
    return (
      <Submitted
        studio={studio}
        registration={state.submitted}
        onChange={(memberId, submitted) =>
          setState((prev) => (prev.submitted?.member_id === memberId ? { ...prev, submitted } : prev))
        }
      />
    );
  }
  if (!studio.verified) return <ClosedStudioNotice />;
  return <RegisterForm {...props} />;
}

type SubmittedProps = {
  studio: Studio;
  registration: Registration;
  onChange: (memberId: number, registration: Registration | null) => void;
};

function Submitted({ studio, registration: r, onChange }: SubmittedProps) {
  const toast = useToast();
  const showError = useErrorToast();
  const key = studioKey('goyo_register', studio.code);
  const guide = r.payment_guide;
  const badge = !guide
    ? ({ label: '운영자 확인 대기', color: 'yellow' } as const)
    : r.paid_reported
      ? ({ label: '입금 확인 요청 완료', color: 'green' } as const)
      : ({ label: '입금 확인 대기', color: 'yellow' } as const);

  // 응답이 늦게 오는 사이에 새 등록 카드를 냈으면 그 카드는 화면에도 저장소에도 남아야 한다
  const settle = (next: Registration | null) => {
    if (storeGet<Registration>(key)?.member_id === r.member_id) storeSet(key, null);
    onChange(r.member_id, next);
  };
  const forget = () => settle(null);

  const reportPaid = async (name: string) => {
    try {
      const res = await api<{ depositor_name: string }>(`/api/register/${r.member_id}/paid`, {
        method: 'POST',
        body: JSON.stringify({ phone: r.phone, depositor_name: name }),
      });
      settle({ ...r, paid_reported: true, depositor_name: res.depositor_name });
      toast({ body: '입금 완료 알림을 보냈어요. 운영자가 확인하면 등록돼요.' });
    } catch (e) {
      if (!(e instanceof ApiError) || (e.status !== 404 && e.status !== 409)) throw e;
      forget();
      showError(e.message);
    }
  };

  return (
    <Card>
      <VStack gap={4}>
        <VStack gap={2}>
          <HStack>
            <Token label={badge.label} color={badge.color} />
          </HStack>
          <Heading level={1}>등록 카드를 받았어요 · 아직 등록 전이에요</Heading>
          <Text type="supporting" color="secondary">
            ① 카드 제출(완료) · ② 입금 · ③ 운영자 확인 후 등록
          </Text>
        </VStack>
        {guide ? (
          <VStack gap={2}>
            <Text color="secondary">
              {r.product?.title} · <Text weight="bold">{won(guide.price)}</Text>
            </Text>
            <PaymentGuide studio={studio} amount={guide.price} bankInfo={guide.bank_info} />
            {r.paid_reported ? (
              <Banner
                status="info"
                title={`입금자명 ${r.depositor_name}으로 확인을 요청했어요.`}
                description={`${studio.instructor_name} 확인 후 등록이 완료돼요.`}
              />
            ) : (
              <DepositorForm busyKey={`register-paid:${r.member_id}`} defaultName={r.name} onSubmit={reportPaid} />
            )}
          </VStack>
        ) : (
          <Banner status="info" title="운영자가 확인한 뒤 수강권을 정해 드려요" />
        )}
        <ContactButtons
          phone={studio.phone}
          smsBody={`[${r.name}] ${r.paid_reported ? '등록 카드 제출하고 입금했어요' : '등록 카드 제출했어요'}. 확인 부탁드려요.`}
          smsLabel="운영자에게 문자로 알리기"
        />
        <Button
          label="내 등록 상태 보기"
          variant={guide && !r.paid_reported ? 'secondary' : 'primary'}
          size="lg"
          onClick={() => navigate({ mode: 'pass' })}
        />
        <Button label="새 등록 카드 작성" variant="ghost" onClick={forget} />
      </VStack>
    </Card>
  );
}

type Errors = { name?: string; phone?: string; emergency?: string; form?: string };

function RegisterForm({ studio, products, trial, onRegistered, state, setState }: Props) {
  const showError = useErrorToast();
  const [busy, run] = useBusy(`register-card:${studio.code}`);
  const [name, setName] = useState(trial?.booking.name ?? '');
  const [phone, setPhone] = useState(fmtPhone(trial?.phone ?? ''));
  const [relation, setRelation] = useState('');
  const [emergency, setEmergency] = useState('');
  const [memo, setMemo] = useState('');
  const [consent, setConsent] = useState({ privacy: false, liability: false });
  const [errors, setErrors] = useState<Errors>({});
  const { productId, symptoms, healthAgreed } = state;

  const clear = (field?: keyof Errors) => setErrors((prev) => ({ ...prev, ...(field && { [field]: '' }), form: '' }));
  const pick = (patch: Partial<RegisterState>) => {
    setErrors({});
    setState((prev) => ({ ...prev, ...patch }));
  };

  const submit = () => {
    const trimmed = { name: name.trim(), phone: phone.trim(), emergency_contact: emergency.trim() };
    const problems: Errors = {
      name: trimmed.name ? '' : NAME_REQUIRED_MESSAGE,
      phone: isMobile(trimmed.phone) ? '' : MOBILE_MESSAGE,
      emergency:
        trimmed.emergency_contact && !isPhone(trimmed.emergency_contact) ? '전화번호를 확인해 주세요.' : '',
      form: consent.privacy && consent.liability ? '' : CONSENT_MESSAGE,
    };
    setErrors(problems);
    if (Object.values(problems).some(Boolean)) return;
    run(async () => {
      try {
        const res = await api<{ member: { id: number }; product: Registration['product']; payment_guide: PaymentInfo | null }>(
          '/api/register',
          {
            method: 'POST',
            body: JSON.stringify({
              ...trimmed,
              emergency_relation: relation.trim(),
              product_id: productId,
              memo: composeMemo(symptoms, memo),
              health_agreed: healthAgreed,
              privacy_agreed: consent.privacy,
              liability_agreed: consent.liability,
            }),
          },
        );
        storeSet(studioKey('goyo_trial', studio.code), null);
        onRegistered();
        const submitted: Registration = {
          member_id: res.member.id,
          name: trimmed.name,
          phone: trimmed.phone,
          product: res.product,
          payment_guide: res.payment_guide,
          paid_reported: false,
          depositor_name: '',
        };
        if (res.payment_guide) storeSet(studioKey('goyo_register', studio.code), submitted);
        setState((prev) => ({ ...prev, submitted, symptoms: [], healthAgreed: false }));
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
            {studio.name} · 신규 회원 등록 카드
          </Text>
          <Heading level={1}>반가워요 :)</Heading>
          <Text type="supporting" color="secondary">
            안전한 수업을 위해 아래 정보를 1분만 입력해 주세요.
          </Text>
        </VStack>
        {trial && <Banner status="info" title="체험 때 남기신 정보로 채웠어요" />}
        <TextInput
          label="이름 *"
          placeholder="예: 홍길동"
          value={name}
          onChange={(value) => {
            setName(value.slice(0, 30));
            clear('name');
          }}
          status={errorStatus(errors.name)}
        />
        <PhoneInput
          label="연락처 * (뒤 4자리로 QR 출석해요)"
          placeholder="010-0000-0000"
          value={phone}
          onChange={(value) => {
            setPhone(value);
            clear('phone');
          }}
          status={errorStatus(errors.phone)}
        />
        <RadioList
          label="희망 수강권"
          value={String(productId ?? '')}
          onChange={(value) => pick({ productId: value ? Number(value) : null })}
        >
          {products.map((p) => (
            <RadioListItem key={p.id} value={String(p.id)} label={p.title} />
          ))}
          <RadioListItem value="" label="상담 후 결정" />
        </RadioList>
        <HealthFields
          agreed={healthAgreed}
          onAgreedChange={(agreed) => {
            pick({ healthAgreed: agreed, ...(!agreed && { symptoms: [] }) });
            if (!agreed) setMemo('');
          }}
          label="불편한 부위 / 주의 사항"
          options={SYMPTOMS}
          symptoms={symptoms}
          onSymptomsChange={(next) => pick({ symptoms: next })}
          placeholder="기타 운영자에게 알릴 내용을 적어 주세요."
          memo={memo}
          onMemoChange={(value) => {
            setMemo(value);
            clear();
          }}
        />
        <VStack gap={2}>
          <Text weight="semibold">비상 연락처 (선택)</Text>
          <TextInput
            label="비상 연락처 관계"
            isLabelHidden
            placeholder="관계 (예: 어머니)"
            value={relation}
            onChange={(value) => {
              setRelation(value.slice(0, 20));
              clear();
            }}
          />
          <PhoneInput
            label="비상 연락처"
            isLabelHidden
            placeholder="010-0000-0000"
            value={emergency}
            onChange={(value) => {
              setEmergency(value);
              clear('emergency');
            }}
            status={errorStatus(errors.emergency)}
          />
          <Text type="supporting" color="secondary">
            그분의 동의를 받은 번호만 적어 주세요.
          </Text>
        </VStack>
        <ConsentFields
          privacyLabel="[필수] 출석 및 수강 관리를 위한 개인정보 수집·이용 동의"
          privacySummary={`${withSubject(studio.name)} 이름·연락처·희망 수강권을 수강 관리와 안내에 쓰고, 비상 연락처(선택)는 응급 상황에만 써요. 수강하는 동안 출석·결제 기록과 입금자명이 더해져요. 회원을 삭제할 때까지 보관하고, 결제 이력은 결제일부터 1년 보관해요. 만 14세 이상만 이용할 수 있어요.`}
          value={consent}
          onChange={(value) => {
            setConsent(value);
            clear();
          }}
        />
        <VStack gap={2}>
          {errors.form && <FieldStatus type="error" message={errors.form} variant="detached" />}
          <Button label="등록 카드 제출하기" variant="primary" size="lg" isLoading={busy} onClick={submit} />
        </VStack>
      </VStack>
    </Card>
  );
}
