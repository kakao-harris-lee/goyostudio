import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';

const PAGES = [
  ['/terms', '이용약관'],
  ['/privacy', '개인정보 처리방침'],
];

export function LegalLinks({ isNewTab }: { isNewTab?: boolean }) {
  return (
    <HStack gap={4} justify="center" wrap="wrap">
      {PAGES.map(([href, label]) => (
        <Link key={href} href={href} target={isNewTab ? '_blank' : undefined} type="supporting" color="secondary" hasUnderline>
          {label}
        </Link>
      ))}
    </HStack>
  );
}
