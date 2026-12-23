import { useToast } from '@astryxdesign/core/Toast';
import { useCallback, useState } from 'react';
import { useErrorToast } from '../lib/useErrorToast';

// 강사 화면의 토스트에는 회원 이름이 들 수 있어, 화면을 벗어나면 모두 닫고 늦게 온 응답은 띄우지 않는다
export type ToastScope = { isOpen: boolean; dismissers: (() => void)[] };

let current: ToastScope = { isOpen: true, dismissers: [] };

export const openToastScope = () => (current = { isOpen: true, dismissers: [] });

export const closeToasts = (scope = current) => {
  scope.isOpen = false;
  scope.dismissers.splice(0).forEach((dismiss) => dismiss());
};

export function useInstructorToast() {
  const toast = useToast();
  const showErrorToast = useErrorToast();
  const [scope] = useState(() => current);
  const notify = useCallback(
    (body: string) => {
      if (scope.isOpen) scope.dismissers.push(toast({ body }));
    },
    [scope, toast],
  );
  const showError = useCallback(
    (message: string, uniqueID?: string) => {
      if (!scope.isOpen) return;
      const dismiss = showErrorToast(message, uniqueID);
      if (dismiss) scope.dismissers.push(dismiss);
    },
    [scope, showErrorToast],
  );
  return { notify, showError };
}
