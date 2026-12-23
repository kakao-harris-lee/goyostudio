import { useToast } from '@astryxdesign/core/Toast';
import { useErrorToast } from '../lib/useErrorToast';

export function useShare() {
  const toast = useToast();
  const showError = useErrorToast();
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      toast({ body: done });
    } catch {
      showError('복사 권한을 확인해 주세요.');
    }
  };
  const send = async (channel: 'SMS' | 'SHARE', message: string) => {
    if (channel === 'SMS') location.href = `sms:?body=${encodeURIComponent(message)}`;
    // 공유 창을 사용자가 닫아도 오류로 알리지 않는다
    else if (navigator.share) await navigator.share({ text: message }).catch(() => {});
    else await copy(message, '문구가 복사됐어요. 카톡/문자에 붙여넣어 주세요.');
  };
  return { send, copy };
}
