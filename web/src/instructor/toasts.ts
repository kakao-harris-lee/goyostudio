import { useToast } from '@astryxdesign/core/Toast';
import { createContext, useCallback, useContext } from 'react';
import { useErrorToast } from '../lib/useErrorToast';

// 강사 화면의 토스트에는 회원 이름이 들 수 있어, 화면을 벗어나면 모두 닫고 늦게 온 응답은 띄우지 않는다
export type ToastScope = { isOpen: boolean; dismissers: (() => void)[] };

export const newToastScope = (): ToastScope => ({ isOpen: true, dismissers: [] });

// 화면 밖의 401 리스너가 닫을 수 있게 지금 떠 있는 범위를 들고 있는다
let current = newToastScope();

export const ToastScopeContext = createContext(current);

export const openToasts = (scope: ToastScope) => {
  scope.isOpen = true;
  current = scope;
};

export const dismissToasts = (scope: ToastScope) => scope.dismissers.splice(0).forEach((dismiss) => dismiss());

export const closeToasts = (scope = current) => {
  scope.isOpen = false;
  dismissToasts(scope);
};

export function useInstructorToast(own?: ToastScope) {
  const toast = useToast();
  const showErrorToast = useErrorToast();
  const inherited = useContext(ToastScopeContext);
  const scope = own ?? inherited;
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
