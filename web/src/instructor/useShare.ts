import { useToast } from '@astryxdesign/core/Toast';
import { api } from '../lib/api';
import { useErrorToast } from '../lib/useErrorToast';

type Recipient = { phone?: string; memberId?: number; reason?: string };

export function useShare() {
  const toast = useToast();
  const showError = useErrorToast();
  const copy = async (text: string, done = '복사됐어요.') => {
    try {
      await navigator.clipboard?.writeText(text);
      toast({ body: done });
      return true;
    } catch {
      showError('복사 권한을 확인해 주세요.');
      return false;
    }
  };
  const send = async (
    channel: 'SMS' | 'SHARE' | 'COPY',
    message: string,
    { phone = '', memberId, reason = 'GUIDE' }: Recipient = {},
  ) => {
    if (memberId) {
      try {
        await api('/api/contact', {
          method: 'POST',
          body: JSON.stringify({ member_id: memberId, channel, reason }),
        });
      } catch (e) {
        showError((e as Error).message);
        return false;
      }
    }
    if (channel === 'SMS') location.href = `sms:${phone.replace(/\D/g, '')}?body=${encodeURIComponent(message)}`;
    // 공유 창을 사용자가 닫아도 오류로 알리지 않는다
    else if (channel === 'SHARE' && navigator.share) await navigator.share({ text: message }).catch(() => {});
    else return copy(message, '문구가 복사됐어요. 카톡/문자에 붙여넣어 주세요.');
    return true;
  };
  return { send, copy };
}
