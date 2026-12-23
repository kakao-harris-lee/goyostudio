import { useErrorToast } from '../lib/useErrorToast';

export function useAction() {
  const showError = useErrorToast();
  return async (task: () => Promise<void>) => {
    try {
      await task();
      return true;
    } catch (e) {
      showError((e as Error).message);
      return false;
    }
  };
}
