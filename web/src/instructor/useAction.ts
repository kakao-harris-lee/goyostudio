import { useInstructorToast } from './toasts';

export function useAction() {
  const { showError } = useInstructorToast();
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
