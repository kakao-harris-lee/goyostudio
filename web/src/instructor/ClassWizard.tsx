import { useToast } from '@astryxdesign/core/Toast';
import { useState } from 'react';
import type { Dashboard } from '../lib/types';
import { classFlow } from './classFlow';
import { patched, startProgress, type Progress, type ProgressChange } from './flow';
import { Wizard } from './Wizard';

type Open = { classId?: number; progress: Progress };

// 새 수업 위자드는 닫거나 다른 화면에 다녀와도 입력하던 단계가 남아야 한다
let kept: { studio: string; progress: Progress } | null = null;

export const forgetClassDraft = () => {
  kept = null;
};

export function useClassWizard(dashboard: Dashboard, reload: () => Promise<void>) {
  const toast = useToast();
  const { studio } = dashboard;
  const [wizard, setWizard] = useState<Open | null>(null);

  const saved = async (message: string) => {
    toast({ body: message });
    await reload();
  };
  const editing = dashboard.classes.find((c) => c.id === wizard?.classId);
  // 수정하던 수업이 그사이 삭제되면 "수업 추가"로 바뀌지 않게 닫는다
  const flow = wizard && (wizard.classId === undefined || editing) ? classFlow(editing, saved) : null;

  const open = (classId?: number) => {
    const resumed = classId === undefined && kept?.studio === studio.code ? kept.progress : null;
    const target = dashboard.classes.find((c) => c.id === classId);
    const progress = resumed ?? startProgress(classFlow(target, saved));
    // 닫지 않고 화면이 내려가도(401, 뒤로 가기) 남도록 열 때부터 담아 둔다
    kept = classId === undefined ? { studio: studio.code, progress } : null;
    setWizard({ classId, progress });
  };
  const change: ProgressChange = (id, patch) => {
    if (kept?.progress.id === id) kept = { ...kept, progress: patched(kept.progress, patch) };
    setWizard((prev) => (prev?.progress.id === id ? { ...prev, progress: patched(prev.progress, patch) } : prev));
  };
  const done = (id: number) => {
    if (kept?.progress.id === id) kept = null;
    setWizard((prev) => (prev?.progress.id === id ? null : prev));
  };

  const element = wizard && flow && (
    <Wizard
      flow={flow}
      progress={wizard.progress}
      busyKey={`flow:${studio.code}:${flow.key}`}
      onChange={change}
      onDone={done}
      onClose={() => setWizard(null)}
    />
  );
  return { open, element };
}
