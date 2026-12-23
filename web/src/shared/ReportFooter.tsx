import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { TextArea } from '@astryxdesign/core/TextArea';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api } from '../lib/api';
import { useBusy } from '../lib/useBusy';
import { useErrorToast } from '../lib/useErrorToast';

export function ReportFooter() {
  const showError = useErrorToast();
  const [busy, run] = useBusy();
  const [isOpen, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  if (sent) return <Banner status="success" title="신고가 접수됐어요. 운영자가 확인할게요." />;

  const submit = () =>
    run(async () => {
      try {
        await api('/api/public/report', { method: 'POST', body: JSON.stringify({ reason }) });
        setSent(true);
      } catch (e) {
        const { message, status } = e as Error & { status?: number };
        if (status === 400) setError(message);
        else showError(message);
      }
    });

  return (
    <VStack gap={2}>
      <VStack align="center">
        <Link type="supporting" color="secondary" onClick={() => setOpen(!isOpen)}>
          이 스튜디오 신고
        </Link>
      </VStack>
      {isOpen && (
        <VStack gap={2}>
          <TextArea
            label="신고 사유를 적어 주세요 (5자 이상)"
            isLabelHidden
            placeholder="신고 사유를 적어 주세요 (5자 이상)"
            description="연락처 같은 개인정보는 적지 마세요."
            rows={3}
            htmlMaxLength={300}
            value={reason}
            onChange={(value) => {
              setReason(value);
              setError('');
            }}
            status={error ? { type: 'error', message: error } : undefined}
          />
          <Button label="보내기" isLoading={busy} onClick={submit} />
        </VStack>
      )}
    </VStack>
  );
}
