import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { readRoute } from '../lib/route';
import type { Dashboard, DashboardProduct } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { patched, startProgress, type Flow, type Progress, type ProgressChange } from './flow';
import { keep, readKept } from './kept';
import { productBody, productFlow, settingsFlow } from './settingsFlow';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { Wizard } from './Wizard';

const DRAFT = 'settings:draft';

type Open = { key: string; progress: Progress };

export function useSettingsWizard(dashboard: Dashboard, reload: () => Promise<void>) {
  const { notify } = useInstructorToast();
  const { code } = dashboard.studio;
  const [wizard, setWizard] = useState<Open | null>(null);

  const saved = async (message: string) => {
    if (code !== readRoute().studio) return;
    notify(message);
    await reload();
  };
  const done = (id: number) => {
    if (readKept<Open>(DRAFT)?.progress.id === id) keep(DRAFT, undefined);
    setWizard((prev) => (prev?.progress.id === id ? null : prev));
  };
  const flowFor = (key: string, progressId?: number): Flow | null => {
    const [kind, arg] = key.split(':');
    if (kind !== 'product') return settingsFlow(dashboard, arg, saved);
    if (!arg) return productFlow(undefined, saved);
    const product = dashboard.products.find((p) => p.id === Number(arg));
    if (!product) return null;
    return productFlow(
      product,
      saved,
      <ProductActions code={code} product={product} onSaved={saved} onDone={() => done(progressId!)} />,
    );
  };

  const open = (key: string) => {
    const kept = readKept<Open>(DRAFT);
    const progress = kept?.key === key ? kept.progress : startProgress(flowFor(key)!);
    // 저장된 수강권을 고치던 창은 닫으면 버린다
    if (!key.startsWith('product:')) keep(DRAFT, { key, progress });
    setWizard({ key, progress });
  };
  const change: ProgressChange = (id, patch) => {
    const kept = readKept<Open>(DRAFT);
    if (kept?.progress.id === id) {
      const next = patched(kept.progress, patch);
      // 닫고 다시 연 사람이 비밀번호를 모른 채 저장할 수 없어야 한다
      keep(DRAFT, { ...kept, progress: { ...next, draft: { ...next.draft, current_password: '' } } });
    }
    setWizard((prev) => (prev?.progress.id === id ? { ...prev, progress: patched(prev.progress, patch) } : prev));
  };

  const flow = wizard && flowFor(wizard.key, wizard.progress.id);
  const element = wizard && flow && (
    <Wizard
      flow={flow}
      progress={wizard.progress}
      busyKey={`flow:${code}:${flow.key}`}
      onChange={change}
      onDone={done}
      onClose={() => setWizard(null)}
    />
  );
  return { open, element };
}

type ActionsProps = {
  code: string;
  product: DashboardProduct;
  onSaved: (message: string) => Promise<void>;
  onDone: () => void;
};

function ProductActions({ code, product, onSaved, onDone }: ActionsProps) {
  const attempt = useAction();
  const [busy, run] = useBusy(`product:${code}:${product.id}`);
  const [confirming, setConfirming] = useState(false);
  const change = (init: RequestInit, message: string) =>
    run(async () => {
      await attempt(async () => {
        await api(`/api/products/${product.id}`, init);
        onDone();
        await onSaved(message);
      });
    });

  return (
    <HStack gap={2} wrap="wrap">
      <Button
        label={product.is_active ? '숨기기' : '다시 보이기'}
        isLoading={busy}
        onClick={() =>
          change(
            { method: 'PUT', body: productBody(product, !product.is_active) },
            product.is_active ? '수강권을 숨겼어요.' : '수강권을 다시 보이게 했어요.',
          )
        }
      />
      <Button label="삭제" variant="destructive" isDisabled={busy} onClick={() => setConfirming(true)} />
      <AlertDialog
        isOpen={confirming}
        onOpenChange={() => setConfirming(false)}
        title={`'${product.title}' 수강권을 삭제할까요?`}
        description="이미 접수된 재등록 요청은 그대로 유지돼요."
        cancelLabel="취소"
        actionLabel="삭제"
        onAction={() => {
          setConfirming(false);
          change({ method: 'DELETE' }, '수강권을 삭제했어요.');
        }}
      />
    </HStack>
  );
}

let setupFor = '';

export const requestSetup = (code: string) => {
  setupFor = code;
};

export function SetupWizard({ dashboard, reload }: { dashboard: Dashboard; reload: () => Promise<void> }) {
  const { open, element } = useSettingsWizard(dashboard, reload);
  useEffect(() => {
    if (setupFor !== dashboard.studio.code) return;
    setupFor = '';
    open('settings');
  }, []);
  return element;
}
