import { useContext } from 'react';
import { api } from '../lib/api';
import { ToastScopeContext, useInstructorToast } from './toasts';

type Recipient = { phone?: string; memberId?: number; reason?: string };

export function useShare() {
  const { notify, showError } = useInstructorToast();
  const scope = useContext(ToastScopeContext);
  const copy = async (text: string, done = '복사됐어요.') => {
    try {
      await navigator.clipboard?.writeText(text);
      notify(done);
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
      // 기다리는 사이 강사 화면이 닫혔으면 회원의 번호와 문구를 밖으로 내보내지 않는다
      if (!scope.isOpen) return false;
    }
    if (channel === 'SMS') location.href = `sms:${phone.replace(/\D/g, '')}?body=${encodeURIComponent(message)}`;
    // 공유 창을 사용자가 닫아도 오류로 알리지 않는다
    else if (channel === 'SHARE' && navigator.share)
      return navigator.share({ text: message }).then(
        () => true,
        () => false,
      );
    else return copy(message, '문구가 복사됐어요. 카톡/문자에 붙여넣어 주세요.');
    return true;
  };
  return { send, copy };
}
