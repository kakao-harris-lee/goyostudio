import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { PROVIDER_NAMES, useSocialStatus, type Provider } from '../lib/social';
import type { Studio } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';
import { LegalLinks } from '../shared/LegalLinks';

type Props = { hasStudio: boolean; onLogin: (studio: Studio) => void; onBack: () => void };

export function Login({ hasStudio, onLogin, onBack }: Props) {
  const showError = useErrorToast();
  const [busy, run] = useBusy('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [social] = useSocialStatus();
  const linkHint: Provider | undefined = history.state?.linkHint;
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const submit = () =>
    run(async () => {
      try {
        const res = await api<{ studio: Studio }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        // 응답 전에 다른 화면으로 갔으면 끌어오지 않는다
        if (shown.current) onLogin(res.studio);
      } catch (e) {
        showError((e as Error).message);
      }
    });

  return (
    <VStack gap={4}>
      <Heading level={1}>강사 로그인</Heading>
      {linkHint && (
        <Banner status="info" title={`로그인한 뒤 설정에서 ${PROVIDER_NAMES[linkHint]} 계정을 연결할 수 있어요.`} />
      )}
      <TextInput
        label="이메일"
        type="email"
        autoComplete="username"
        autoCapitalize="off"
        size="lg"
        value={email}
        onChange={setEmail}
      />
      <TextInput
        label="비밀번호"
        type="password"
        autoComplete="current-password"
        size="lg"
        value={password}
        onChange={setPassword}
        onEnter={submit}
      />
      <VStack gap={2}>
        <Button label="로그인" variant="primary" size="lg" isLoading={busy} onClick={submit} />
        {social?.providers.map((provider) => (
          <Button
            key={provider}
            label={`${PROVIDER_NAMES[provider]}로 로그인`}
            size="lg"
            onClick={() => location.assign(`/api/auth/social/${provider}/start?intent=login`)}
          />
        ))}
        <Button label={hasStudio ? '출석 화면으로' : '처음으로'} variant="ghost" size="lg" onClick={onBack} />
      </VStack>
      <Text type="supporting" color="secondary">
        비밀번호를 잊으셨다면 운영자에게 문의해 주세요.
      </Text>
      <LegalLinks />
    </VStack>
  );
}
