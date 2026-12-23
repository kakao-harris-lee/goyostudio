import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { dateText } from '../lib/format';
import {
  clearSocialResult,
  peekSocialResult,
  PROVIDER_NAMES,
  type Provider,
  type SocialStatus,
} from '../lib/social';
import { useBusy } from '../lib/useBusy';
import { patched, startProgress, type Flow, type Progress } from './flow';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { Wizard } from './Wizard';

// 돌아온 주소에는 제공자가 없어서, 떠나기 전에 적어 둔다
const LINKING_KEY = 'goyo_social_linking';

const linkFlow = (provider: Provider): Flow => ({
  key: `social-link:${provider}`,
  title: `${PROVIDER_NAMES[provider]} 계정 연결`,
  draft: { current_password: '' },
  noSummary: true,
  submitLabel: '연결하기',
  steps: [
    {
      key: 'current_password',
      title: `${PROVIDER_NAMES[provider]} 계정을 연결하려면 현재 비밀번호를 입력해 주세요`,
      kind: 'password',
      maxlength: 128,
    },
  ],
  submit: async (d) => {
    const { url } = await api<{ url: string }>(`/api/auth/social/${provider}/link`, {
      method: 'POST',
      body: JSON.stringify({ password: d.current_password }),
    });
    sessionStorage.setItem(LINKING_KEY, provider);
    location.assign(url);
  },
});

type Props = { code: string; status: SocialStatus; reload: () => Promise<void> };

export function SocialCard({ code, status, reload }: Props) {
  const { notify, showError } = useInstructorToast();
  const attempt = useAction();
  const [busy, run] = useBusy(`social-unlink:${code}`);
  const [linking, setLinking] = useState<{ provider: Provider; progress: Progress }>();
  const [unlinking, setUnlinking] = useState<Provider>();
  // 키를 뺀 제공자의 연결도 끊을 수 있어야 한다
  const shown = [...new Set([...status.providers, ...(status.linked ?? []).map((l) => l.provider)])];

  useEffect(() => {
    const result = peekSocialResult();
    if (!result) return;
    clearSocialResult();
    const provider = sessionStorage.getItem(LINKING_KEY) as Provider | null;
    sessionStorage.removeItem(LINKING_KEY);
    const account = `${(provider && PROVIDER_NAMES[provider]) || '소셜'} 계정`;
    if (result === 'linked') notify(`${account}을 연결했어요.`);
    else if (result === 'cancelled') notify('계정 연결을 취소했어요.');
    else if (result === 'taken') showError(`이 ${account}은 다른 스튜디오에 연결돼 있어요.`);
    else if (result === 'failed') {
      // 로그인한 채 소셜 로그인이 어긋나도 이 화면으로 돌아온다
      showError(`${(provider && PROVIDER_NAMES[provider]) || '소셜'} 로그인을 마치지 못했어요. 다시 시도해 주세요.`);
    }
  }, [notify, showError]);

  const unlink = (provider: Provider) =>
    run(async () => {
      await attempt(async () => {
        await api(`/api/auth/social/${provider}`, { method: 'DELETE' });
        notify(`${PROVIDER_NAMES[provider]} 계정 연결을 끊었어요.`);
      });
      await reload();
    });

  return (
    <Card>
      <VStack gap={2}>
        <Text weight="bold">소셜 로그인</Text>
        <Text type="supporting" color="secondary">
          연결하면 비밀번호 없이 로그인할 수 있어요.
        </Text>
        <List hasDividers>
          {shown.map((provider) => {
            const linked = status.linked?.find((l) => l.provider === provider);
            return (
              <ListItem
                key={provider}
                label={PROVIDER_NAMES[provider]}
                description={
                  linked
                    ? [
                        '연결됨',
                        dateText(linked.linked_at),
                        !status.providers.includes(provider) && '지금은 로그인에 쓸 수 없어요',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : '연결 안 됨'
                }
                endContent={
                  linked ? (
                    <Button label="연결 끊기" isDisabled={busy} onClick={() => setUnlinking(provider)} />
                  ) : (
                    <Button
                      label="연결하기"
                      onClick={() => setLinking({ provider, progress: startProgress(linkFlow(provider)) })}
                    />
                  )
                }
              />
            );
          })}
        </List>
      </VStack>
      {linking && (
        <Wizard
          flow={linkFlow(linking.provider)}
          progress={linking.progress}
          busyKey={`social-link:${code}`}
          onChange={(id, patch) =>
            setLinking((prev) =>
              prev?.progress.id === id ? { ...prev, progress: patched(prev.progress, patch) } : prev,
            )
          }
          onDone={() => setLinking(undefined)}
          onClose={() => setLinking(undefined)}
        />
      )}
      <AlertDialog
        isOpen={!!unlinking}
        onOpenChange={() => setUnlinking(undefined)}
        title={unlinking ? `${PROVIDER_NAMES[unlinking]} 계정 연결을 끊을까요?` : ''}
        description="끊은 뒤에도 이메일과 비밀번호로 로그인할 수 있어요. 이 계정으로 이미 로그인한 다른 기기는 그대로예요. 내보내려면 비밀번호를 바꿔 주세요."
        cancelLabel="닫기"
        actionLabel="연결 끊기"
        onAction={() => {
          setUnlinking(undefined);
          unlink(unlinking!);
        }}
      />
    </Card>
  );
}
