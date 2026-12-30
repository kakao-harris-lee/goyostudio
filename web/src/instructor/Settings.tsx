import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useContext, useLayoutEffect, useState } from 'react';
import { api } from '../lib/api';
import { navigate, type AdminTab } from '../lib/route';
import { storeSet, studioKey } from '../lib/storage';
import { peekSocialResult, useSocialStatus } from '../lib/social';
import { studioLink } from '../lib/templates';
import type { Dashboard } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { LegalLinks } from '../shared/LegalLinks';
import { AboutSettings } from './AboutSettings';
import { DetailTip } from './DetailTip';
import { shownValue } from './flow';
import { keep, useKept } from './kept';
import { QrCode, QrPoster } from './QrPoster';
import { Sections } from './Sections';
import { productSummary, STUDIO_STEPS } from './settingsFlow';
import { useSettingsWizard } from './SettingsWizard';
import { SocialCard } from './SocialCard';
import { ToastScopeContext, useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { useShare } from './useShare';
import { SummaryRow } from './Wizard';

type Props = {
  dashboard: Dashboard;
  visit: number;
  reload: () => Promise<void>;
  onTab: (tab: AdminTab) => void;
};

export function Settings({ dashboard, visit, reload, onTab }: Props) {
  const { studio, products } = dashboard;
  const wizard = useSettingsWizard(dashboard, reload);
  const values = studio as unknown as Record<string, unknown>;
  const [social, reloadSocial] = useSocialStatus();
  // 계정 연결을 마치고 돌아온 결과는 계정 구역의 소셜 로그인 카드가 알린다
  const [section, setSection] = useKept('settings:section', 'qr');
  useLayoutEffect(() => {
    if (!studio.is_demo && peekSocialResult()) setSection('account');
  }, []);

  return (
    <VStack gap={4}>
      <Heading level={1}>설정</Heading>
      <Sections
        label="설정 구역"
        value={section}
        onChange={setSection}
        sections={[
          { key: 'qr', label: '출석 QR', content: <CheckinQr dashboard={dashboard} /> },
          {
            key: 'about',
            label: '소개',
            content: (
              <AboutSettings dashboard={dashboard} visit={visit} onEdit={(key) => wizard.open(`settingsEdit:${key}`)} />
            ),
          },
          {
            key: 'info',
            label: '기본 정보',
            content: (
              <>
                <Card variant="muted">
                  <HStack gap={2} justify="between" align="center" wrap="wrap">
                    <DetailTip label="처음부터 다시 설정" lines={['기본 정보·송금 계좌·안내 기준을 차례로 점검해요.']}>
                      <Text weight="bold" color="accent">
                        처음부터 다시 설정
                      </Text>
                    </DetailTip>
                    <Button label="다시 설정하기" variant="primary" onClick={() => wizard.open('settings')} />
                  </HStack>
                </Card>
                <Card>
                  <VStack gap={2}>
                    <Text weight="bold">스튜디오 정보 · 송금 연결 · 규칙</Text>
                    <List hasDividers>
                      <SummaryRow label="스튜디오 코드" value={studio.code} />
                      {STUDIO_STEPS.map((s) => (
                        <SummaryRow
                          key={s.key}
                          label={s.label!}
                          value={shownValue(s, values[s.key])}
                          onClick={() => wizard.open(`settingsEdit:${s.key}`)}
                        />
                      ))}
                    </List>
                  </VStack>
                </Card>
                <Card variant="muted">
                  <HStack gap={2} justify="between" align="center" wrap="wrap">
                    <Text weight="bold" color="accent">
                      안내 문구
                    </Text>
                    <Button label="메시지 탭 열기" variant="primary" onClick={() => {
                      keep('message:section', 'templates');
                      onTab('message');
                    }} />
                  </HStack>
                </Card>
              </>
            ),
          },
          {
            key: 'products',
            label: '수강권',
            content: (
              <Card>
                <VStack gap={2}>
                  <DetailTip label="수강권과 가격" lines={['숨긴 수강권은 수강생 화면과 승인 버튼에 나오지 않아요.']}>
                    <Text weight="bold">수강권과 가격</Text>
                  </DetailTip>
                  <List hasDividers>
                    {products.map((p) => (
                      <ListItem
                        key={p.id}
                        label={
                          <HStack gap={2} align="center" wrap="wrap">
                            <Text>{p.title}</Text>
                            {!p.is_active && <Token label="숨김" color="gray" />}
                          </HStack>
                        }
                        description={
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            {productSummary(p)}
                          </Text>
                        }
                        onClick={() => wizard.open(`product:${p.id}`)}
                      />
                    ))}
                  </List>
                  <Button label="＋ 수강권 추가" variant="primary" size="lg" onClick={() => wizard.open('product')} />
                </VStack>
              </Card>
            ),
          },
          {
            key: 'account',
            label: '계정',
            content: (
              <>
                {!studio.is_demo && social && (social.providers.length > 0 || !!social.linked?.length) && (
                  <SocialCard code={studio.code} status={social} reload={reloadSocial} />
                )}
                {!studio.is_demo && (
                  <PasswordCard
                    code={studio.code}
                    email={studio.owner_email}
                    hasSocialLink={!!social?.linked?.length}
                    onChanged={reloadSocial}
                  />
                )}
                <DataCard dashboard={dashboard} reload={reload} />
              </>
            ),
          },
        ]}
      />
      <LegalLinks />
      {wizard.element}
    </VStack>
  );
}

function CheckinQr({ dashboard }: { dashboard: Dashboard }) {
  const { studio } = dashboard;
  const { send, copy } = useShare();
  const [poster, setPoster] = useState<{ print: boolean }>();
  const link = studioLink('qr', studio.code);
  const openPoster = (print: boolean) => {
    storeSet(studioKey('goyo_qr_opened', studio.code), true);
    setPoster({ print });
  };
  return (
    <Card variant="muted">
      <VStack gap={2}>
        <DetailTip label="입구 QR 출석 링크" lines={[link]}>
          <Text weight="bold" color="accent">
            입구 QR 출석 링크
          </Text>
        </DetailTip>
        <VStack hAlign="center">
          <VStack width="calc(var(--spacing-12) * 4)">
            <QrCode link={link} label="QR 출석" />
          </VStack>
        </VStack>
        <HStack gap={2} wrap="wrap">
          <Button label="크게 보기" variant="primary" onClick={() => openPoster(false)} />
          <Button label="인쇄" onClick={() => openPoster(true)} />
          <Button label="링크 복사" onClick={() => copy(link, '출석 링크를 복사했어요.')} />
          <Button label="공유" onClick={() => send('SHARE', link)} />
          <Button label="미리보기" variant="ghost" onClick={() => navigate({ mode: 'qr' })} />
        </HStack>
      </VStack>
      {poster && <QrPoster studio={studio} mode="qr" print={poster.print} onClose={() => setPoster(undefined)} />}
    </Card>
  );
}

type PasswordProps = { code: string; email: string; hasSocialLink: boolean; onChanged: () => Promise<void> };

function PasswordCard({ code, email, hasSocialLink, onChanged }: PasswordProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const [busy, run] = useBusy(`password:${code}`);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const columns = useMediaQuery('(min-width: 768px)') ? 2 : 1;
  const change = () =>
    run(async () => {
      await attempt(async () => {
        await api('/api/auth/password', {
          method: 'POST',
          body: JSON.stringify({ current_password: current, new_password: next }),
        });
        setCurrent('');
        setNext('');
        notify('비밀번호를 변경했어요.');
        await onChanged();
      });
    });
  return (
    <Card>
      <VStack gap={2}>
        <Text weight="bold">비밀번호 변경</Text>
        <Text type="supporting" color="secondary" wordBreak="break-all">
          {`로그인 이메일: ${email}`}
        </Text>
        {hasSocialLink && (
          <Text type="supporting" color="secondary">
            비밀번호를 바꾸면 소셜 로그인 연결이 모두 끊겨요. 바꾼 뒤 다시 연결할 수 있어요.
          </Text>
        )}
        <Grid columns={columns} gap={2}>
          <TextInput
            label="현재 비밀번호"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={setCurrent}
          />
          <TextInput
            label="새 비밀번호 (8자 이상)"
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={setNext}
          />
        </Grid>
        <Button label="비밀번호 변경" variant="primary" isLoading={busy} onClick={change} />
      </VStack>
    </Card>
  );
}

function DataCard({ dashboard, reload }: { dashboard: Dashboard; reload: () => Promise<void> }) {
  const { studio, today } = dashboard;
  const { notify } = useInstructorToast();
  const scope = useContext(ToastScopeContext);
  const attempt = useAction();
  const [downloading, runBackup] = useBusy(`backup:${studio.code}`);
  const [resetting, runReset] = useBusy(`reset:${studio.code}`);
  const [confirming, setConfirming] = useState(false);

  const download = () =>
    runBackup(async () => {
      await attempt(async () => {
        const data = await api('/api/backup');
        // 받는 사이에 강사 화면을 벗어났으면 회원 정보가 담긴 파일을 만들지 않는다
        if (!scope.isOpen) return;
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `goyo-backup-${studio.code}-${today}.json`;
        anchor.click();
        // 바로 지우면 일부 브라우저에서 내려받기가 끊긴다
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify('전체 백업 파일을 내려받았어요.');
      });
    });
  const reset = () =>
    runReset(async () => {
      await attempt(async () => {
        await api('/api/reset', { method: 'POST' });
        await reload();
        notify('데모 데이터로 초기화했어요.');
      });
    });

  return (
    <Card>
      <HStack gap={2} wrap="wrap">
        <Button label="백업 파일 내려받기" isLoading={downloading} onClick={download} />
        {studio.is_demo && (
          <Button label="데모 초기화" variant="destructive" isLoading={resetting} onClick={() => setConfirming(true)} />
        )}
      </HStack>
      <AlertDialog
        isOpen={confirming}
        onOpenChange={() => setConfirming(false)}
        title="데모 데이터로 초기화할까요?"
        description="현재 데이터가 모두 지워져요."
        cancelLabel="닫기"
        actionLabel="초기화"
        onAction={() => {
          setConfirming(false);
          reset();
        }}
      />
    </Card>
  );
}
