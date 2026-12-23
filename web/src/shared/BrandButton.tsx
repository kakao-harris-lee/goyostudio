import { Button } from '@astryxdesign/core/Button';
import { showHome } from '../lib/route';
import { Logo } from './Logo';

export function BrandButton({ studioName }: { studioName?: string }) {
  return (
    <Button
      variant="ghost"
      icon={<Logo />}
      label={studioName ? `${studioName} ▾` : '고요 스튜디오'}
      tooltip="다른 스튜디오 선택"
      onClick={() => showHome()}
    />
  );
}
