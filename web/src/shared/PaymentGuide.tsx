import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { won } from '../lib/format';
import type { Studio } from '../lib/types';
import { useErrorToast } from '../lib/useErrorToast';

function tossUrl(studio: Studio, amount: number) {
  const bank = studio.bank_name.trim();
  const account = studio.bank_account.replace(/\D/g, '');
  if (!studio.toss_link_enabled || !bank || !account) return '';
  const url = `supertoss://send?bank=${encodeURIComponent(bank)}&accountNo=${account}`;
  return amount > 0 ? `${url}&amount=${amount}` : url;
}

type Props = { studio: Studio; amount: number; bankInfo?: string };

export function PaymentGuide({ studio, amount, bankInfo }: Props) {
  const toast = useToast();
  const showError = useErrorToast();
  if (!studio.verified) {
    return <Banner status="info" title="송금 안내는 스튜디오 확인이 끝난 뒤에 열려요. 운영자에게 직접 문의해 주세요." />;
  }
  const toss = tossUrl(studio, amount);
  const account = bankInfo || studio.bank_info;
  const kakaopay = studio.kakaopay_url.trim();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(account);
      toast({ body: '계좌번호를 복사했어요.' });
    } catch {
      showError('복사 권한을 확인해 주세요.');
    }
  };
  return (
    <VStack gap={2}>
      {account && (
        <Card padding={3}>
          <VStack gap={2}>
            <VStack gap={1}>
              <Text weight="semibold">{amount ? `입금 계좌 · ${won(amount)}` : '입금 계좌'}</Text>
              <Text type="supporting" color="primary" hasTabularNumbers>
                {account}
              </Text>
            </VStack>
            <Button label="계좌 복사" onClick={copy} />
          </VStack>
        </Card>
      )}
      {toss && <Button label="토스로 바로 송금" variant="ghost" href={toss} />}
      {kakaopay && <Button label="카카오페이 송금" variant="ghost" href={kakaopay} target="_blank" rel="noopener" />}
      {toss && (
        <Text type="supporting" color="secondary">
          토스 앱이 없거나 컴퓨터라면 [계좌 복사]를 누른 뒤 평소 쓰는 은행 앱을 이용해 주세요.
        </Text>
      )}
    </VStack>
  );
}
