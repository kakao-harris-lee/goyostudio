import { useState } from 'react';
import { dropPendingSocial, type PendingSocial } from '../lib/social';
import type { Studio } from '../lib/types';
import { createStudioFlow } from './createStudioFlow';
import { patched, startProgress } from './flow';
import { requestSetup } from './SettingsWizard';
import { Wizard } from './Wizard';

type Props = { social?: PendingSocial; onClose: () => void; onCreated: (studio: Studio) => void };

export function CreateStudio({ social, onClose, onCreated }: Props) {
  const [linkRefused, setLinkRefused] = useState(false);
  const flow = createStudioFlow(
    (studio) => {
      requestSetup(studio.code);
      onClose();
      onCreated(studio);
    },
    social,
    linkRefused,
    () => setLinkRefused(true),
  );
  const [progress, setProgress] = useState(() => startProgress(flow));
  return (
    <Wizard
      flow={flow}
      progress={progress}
      busyKey="studio-create"
      onChange={(id, patch) => setProgress((prev) => (prev.id === id ? patched(prev, patch) : prev))}
      onDone={() => {}}
      onClose={() => {
        if (social) dropPendingSocial();
        onClose();
      }}
    />
  );
}
