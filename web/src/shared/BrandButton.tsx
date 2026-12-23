import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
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
      label={studioName || '고요 스튜디오'}
      endContent={studioName ? <Icon icon="chevronDown" size="sm" /> : undefined}
      onClick={() => showHome()}
    >
      {studioName ? undefined : <Wordmark />}
    </Button>
  );
}
