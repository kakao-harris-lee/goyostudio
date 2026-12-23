import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import logoGoyo from '../assets/logo-goyo.svg';
import { showHome } from '../lib/route';
import { Logo } from './Logo';

export const Wordmark = () => (
  <HStack gap={2} align="center">
    <Logo />
    <HStack height="var(--spacing-5)">
      <img src={logoGoyo} alt="고요 스튜디오" height="100%" />
    </HStack>
  </HStack>
);

export function BrandButton({ studioName }: { studioName?: string }) {
  return (
    <Button
      variant="ghost"
      icon={studioName ? <Logo /> : undefined}
      label={studioName ? `${studioName} ▾` : '고요 스튜디오'}
      onClick={() => showHome()}
    >
      {studioName ? undefined : <Wordmark />}
    </Button>
  );
}
