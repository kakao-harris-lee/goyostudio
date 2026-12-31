import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Dialog } from '@astryxdesign/core/Dialog';
import { FieldStatus } from '@astryxdesign/core/FieldStatus';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TimeInput } from '@astryxdesign/core/TimeInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { VStack } from '@astryxdesign/core/VStack';
import { useContext, useEffect, useRef, type ComponentProps } from 'react';
import { ApiError } from '../lib/api';
import { AddressStep } from './AddressStep';
import { useBusy } from '../lib/useBusy';
import { insecureBanner } from '../shared/InsecureBanner';
import { errorStatus, PhoneInput } from '../student/formParts';
import {
  activeSteps,
  isEmpty,
  isOptional,
  missingStep,
  shownValue,
  type Draft,
  type Flow,
  type Progress,
  type ProgressChange,
  type Step,
} from './flow';
import { dismissToasts, ToastScopeContext } from './toasts';

type Props = {
  flow: Flow;
  progress: Progress;
  busyKey: string;
  onChange: ProgressChange;
  onDone: (id: number) => void;
  onClose: () => void;
};

export function Wizard({ flow, progress, busyKey, onChange, onDone, onClose }: Props) {
  const isWide = useMediaQuery('(min-width: 768px)');
  const [busy, run] = useBusy(busyKey);
  const { id, draft, cur, fromSummary, error } = progress;
  const steps = activeSteps(flow, draft);
  const onSummary = cur === '_summary';
  const step = onSummary ? null : (steps.find((s) => s.key === cur) ?? steps[0]);
  const index = step ? steps.indexOf(step) : steps.length;
  const total = steps.length + (flow.noSummary ? 0 : 1);

  const toasts = useContext(ToastScopeContext);
  const shownStep = useRef(cur);
  useEffect(() => {
    if (shownStep.current === cur) return;
    shownStep.current = cur;
    dismissToasts(toasts);
  }, [toasts, cur]);

  const go = (key: string, patch?: Partial<Progress>) => onChange(id, { cur: key, error: '', ...patch });

  const submit = (values: Draft) =>
    run(async () => {
      const missing = missingStep(flow, values);
      if (missing) return go(missing.key, { fromSummary: true, error: '빠진 항목이 있어요.' });
      try {
        await flow.submit(values);
        onDone(id);
      } catch (e) {
        // 요청 중에 고친 값이 남도록 제출 시점의 values로 덮지 않는다
        onChange(id, (now) => ({
          draft: { ...now.draft, current_password: '' },
          error: (e as Error).message,
          ...(e instanceof ApiError &&
            e.code === 'PASSWORD_REQUIRED' && { cur: 'current_password', fromSummary: !flow.noSummary }),
        }));
      }
    });

  const advance = (values: Draft, returning = fromSummary) => {
    const patch = { draft: values };
    if (returning) {
      const missing = missingStep(flow, values);
      return go(missing?.key ?? '_summary', { ...patch, fromSummary: !!missing });
    }
    const active = activeSteps(flow, values);
    const at = active.findIndex((s) => s.key === cur);
    if (at < active.length - 1) return go(active[at + 1].key, patch);
    if (!flow.noSummary) return go('_summary', patch);
    onChange(id, patch);
    submit(values);
  };

  const back = () => {
    if (fromSummary) return go('_summary', { fromSummary: false });
    if (index > 0) go(steps[index - 1].key);
  };

  return (
    <Dialog
      isOpen
      aria-label={flow.title}
      onOpenChange={(open) => !open && onClose()}
      purpose="form"
      variant={isWide ? 'standard' : 'fullscreen'}
      width={isWide ? 560 : undefined}
      padding={4}
    >
      <VStack gap={4}>
        {!isWide && insecureBanner}
        <HStack gap={2} align="center">
          {(index > 0 || fromSummary) && (
            <IconButton label="이전" icon={<Icon icon="chevronLeft" />} variant="ghost" onClick={back} />
          )}
          <StackItem size="fill">
            <ProgressBar label="진행" isLabelHidden value={index + 1} max={total} />
          </StackItem>
          <IconButton label="닫기" icon={<Icon icon="close" />} variant="ghost" onClick={onClose} />
        </HStack>
        {step ? (
          <StepBody
            key={step.key}
            step={step}
            draft={draft}
            error={error}
            busy={busy}
            nextLabel={index === steps.length - 1 && flow.noSummary ? flow.submitLabel : '다음'}
            canSkip={isOptional(step, draft) && !flow.noSummary}
            onSkip={() => advance(draft)}
            onValue={(value) => onChange(id, { draft: { ...draft, [step.key]: value }, error: '' })}
            onPick={(value) => advance({ ...draft, [step.key]: value })}
            onNext={() => {
              const values = { ...draft };
              if (typeof values[step.key] === 'string' && step.kind !== 'password') {
                values[step.key] = values[step.key].trim();
              }
              const value = values[step.key];
              const problem = isEmpty(value)
                ? isOptional(step, values)
                  ? ''
                  : (step.emptyError ?? '값을 입력해 주세요.')
                : (step.check?.(value, values) ?? '');
              if (problem) return onChange(id, { draft: values, error: problem });
              if (step.parse && value) {
                step.parse(values);
                return advance(values, true);
              }
              advance(values);
            }}
          />
        ) : (
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>입력한 내용을 확인해 주세요</Heading>
              <Text color="secondary">고치려면 줄을 눌러 주세요.</Text>
            </VStack>
            <List hasDividers>
              {steps
                .filter((s) => !s.hidden && s.kind !== 'password')
                .map((s) => (
                  <SummaryRow
                    key={s.key}
                    label={s.label!}
                    value={shownValue(s, draft[s.key])}
                    onClick={() => go(s.key, { fromSummary: true })}
                  />
                ))}
            </List>
            {flow.summaryExtra?.(draft)}
            {error && <FieldStatus type="error" message={error} variant="detached" />}
            <Button label={flow.submitLabel} variant="primary" size="lg" isLoading={busy} onClick={() => submit(draft)} />
            {flow.summaryFooter}
          </VStack>
        )}
      </VStack>
    </Dialog>
  );
}

export function SummaryRow({ label, value, onClick }: { label: string; value: string; onClick?: () => void }) {
  return (
    <ListItem
      // endContent는 줄어들지 않아, 긴 값이 항목 이름을 화면 밖으로 민다
      label={
        <HStack gap={3} justify="between">
          <Text textWrap="nowrap">{label}</Text>
          <StackItem size="fill">
            <Text weight="semibold" maxLines={1} justify="end" display="block">
              {value}
            </Text>
          </StackItem>
        </HStack>
      }
      onClick={onClick}
    />
  );
}

type StepProps = {
  step: Step;
  draft: Draft;
  error: string;
  busy: boolean;
  nextLabel: string;
  canSkip: boolean;
  onValue: (value: unknown) => void;
  onPick: (value: unknown) => void;
  onNext: () => void;
  onSkip: () => void;
};

function StepBody(props: StepProps) {
  const { step, draft, error, onValue, onPick, onNext } = props;
  const value = draft[step.key];
  const selected = (option: unknown) =>
    !isEmpty(value) && (typeof option === 'boolean' ? !!value === option : value === option);
  const head = (
    <VStack gap={1}>
      <Heading level={2}>{step.title}</Heading>
      {step.hint && <Text color="secondary">{step.hint}</Text>}
    </VStack>
  );

  if (step.kind === 'choice') {
    return (
      <VStack gap={4}>
        {head}
        <VStack gap={2}>
          {step.options!.map(([option, label]) => (
            <Button
              key={label}
              label={label}
              size="lg"
              variant={selected(option) ? 'primary' : 'secondary'}
              onClick={() => onPick(option)}
            />
          ))}
        </VStack>
        {error && <FieldStatus type="error" message={error} variant="detached" />}
      </VStack>
    );
  }

  const chosen = String(value ?? '')
    .split(',')
    .filter(Boolean);
  const type = step.kind === 'preset' ? step.input! : step.kind;
  const focus = step.kind !== 'preset' && step.kind !== 'multi';
  const commit = (raw: string) => {
    const clipped = step.maxlength ? raw.slice(0, step.maxlength) : raw;
    const next = step.digits || type === 'number' ? clipped.replace(/\D/g, '') : clipped;
    onValue(step.num && next !== '' ? Number(next) : next);
  };
  const common: Pick<ComponentProps<typeof TextInput>, 'label' | 'isLabelHidden' | 'size' | 'value' | 'status'> = {
    label: step.title,
    isLabelHidden: true,
    size: 'lg',
    value: String(value ?? ''),
    status: errorStatus(error),
  };

  return (
    <VStack gap={4}>
      {head}
      {step.options && (
        <HStack gap={2} wrap="wrap">
          {step.options.map(([option, label]) => (
            <ToggleButton
              key={label}
              label={label}
              isPressed={selected(option)}
              onPressedChange={() => onPick(option)}
            />
          ))}
        </HStack>
      )}
      {step.items && (
        <HStack gap={2} wrap="wrap">
          {step.items.map(([key, label]) => (
            <ToggleButton
              key={key}
              label={label}
              isPressed={chosen.includes(key)}
              onPressedChange={(on) =>
                onValue((on ? [...chosen, key] : chosen.filter((k) => k !== key)).sort().join(','))
              }
            />
          ))}
        </HStack>
      )}
      {step.kind === 'address' ? (
        <VStack gap={2}>
          <AddressStep value={value ?? null} onChange={onValue} onEnter={onNext} />
          {error && <FieldStatus type="error" message={error} variant="detached" />}
        </VStack>
      ) : step.kind === 'multi' ? (
        error && <FieldStatus type="error" message={error} variant="detached" />
      ) : step.consent ? (
        <VStack gap={2}>
          <CheckboxInput
            label={step.consent.label}
            description={step.consent.description}
            value={!!value}
            onChange={onValue}
          />
          {step.consent.below}
          {error && <FieldStatus type="error" message={error} variant="detached" />}
        </VStack>
      ) : type === 'textarea' ? (
        <TextArea
          {...common}
          rows={4}
          placeholder={step.placeholder}
          htmlMaxLength={step.maxlength}
          hasAutoFocus={focus}
          onChange={onValue}
        />
      ) : type === 'date' ? (
        <DateInput
          {...common}
          value={(value || undefined) as ComponentProps<typeof DateInput>['value']}
          onChange={(next) => onValue(next ?? '')}
        />
      ) : type === 'time' ? (
        <TimeInput
          {...common}
          value={(value || undefined) as ComponentProps<typeof TimeInput>['value']}
          hourFormat="24h"
          onChange={(next) => onValue(next ?? '')}
        />
      ) : type === 'tel' ? (
        <PhoneInput {...common} hasAutoFocus={focus} enterKeyHint="next" onEnter={onNext} onChange={commit} />
      ) : (
        <TextInput
          {...common}
          type={type === 'email' || type === 'password' ? type : 'text'}
          inputMode={step.digits || type === 'number' ? 'numeric' : undefined}
          autoComplete={type === 'password' ? 'new-password' : undefined}
          autoCapitalize="off"
          enterKeyHint="next"
          hasAutoFocus={focus}
          onEnter={onNext}
          onChange={commit}
        />
      )}
      {step.note && (
        <Text type="supporting" color="secondary">
          {step.note}
        </Text>
      )}
      <VStack gap={2}>
        <Button label={props.nextLabel} variant="primary" size="lg" isLoading={props.busy} onClick={onNext} />
        {props.canSkip && <Button label="건너뛰기" size="lg" onClick={props.onSkip} />}
      </VStack>
    </VStack>
  );
}
