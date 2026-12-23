import { useState } from 'react';
import { readRoute } from '../lib/route';
import type { Dashboard, InstructorMember } from '../lib/types';
import { patched, startProgress, type Progress, type ProgressChange } from './flow';
import { keep, readKept } from './kept';
import { memberFlow } from './memberFlow';
import { useInstructorToast } from './toasts';
import { Wizard } from './Wizard';

const DRAFT = 'member:draft';

// 수정 창은 열 때의 회원 값과 비교해 바뀐 것만 보낸다. 새 값과 비교하면 그사이 차감된 횟수를 되돌려 쓴다
type Open = { member?: InstructorMember; progress: Progress };

export function useMemberWizard(dashboard: Dashboard, reload: () => Promise<void>) {
  const { notify } = useInstructorToast();
  const { code } = dashboard.studio;
  const [wizard, setWizard] = useState<Open | null>(null);

  const saved = async (message: string) => {
    if (code !== readRoute().studio) return;
    notify(message);
    await reload();
  };
  const gone = wizard?.member && !dashboard.members.some((m) => m.id === wizard.member!.id);
  const flow = wizard && !gone ? memberFlow(wizard.member, saved) : null;

  const open = (member?: InstructorMember) => {
    const progress = (!member && readKept<Progress>(DRAFT)) || startProgress(memberFlow(member, saved));
    keep(DRAFT, member ? undefined : progress);
    setWizard({ member, progress });
  };
  const change: ProgressChange = (id, patch) => {
    const draft = readKept<Progress>(DRAFT);
    if (draft?.id === id) keep(DRAFT, patched(draft, patch));
    setWizard((prev) => (prev?.progress.id === id ? { ...prev, progress: patched(prev.progress, patch) } : prev));
  };
  const done = (id: number) => {
    if (readKept<Progress>(DRAFT)?.id === id) keep(DRAFT, undefined);
    setWizard((prev) => (prev?.progress.id === id ? null : prev));
  };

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
