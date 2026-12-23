import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';

type Props = { phone?: string; smsBody?: string; smsLabel?: string };

export function ContactButtons({ phone, smsBody, smsLabel = '문자' }: Props) {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (!digits) return null;
  return (
    <HStack gap={2} wrap="wrap">
      <Button label="전화" href={`tel:${digits}`} />
      <Button label={smsLabel} href={`sms:${digits}${smsBody ? `?body=${encodeURIComponent(smsBody)}` : ''}`} />
    </HStack>
  );
}
