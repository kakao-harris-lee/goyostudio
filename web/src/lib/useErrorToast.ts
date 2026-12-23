import { useToast } from '@astryxdesign/core/Toast';
import { useCallback } from 'react';

export function useErrorToast() {
  const toast = useToast();
  return useCallback(
    (message: string) => {
      if (message) toast({ body: message, type: 'error', isAutoHide: true });
    },
    [toast],
  );
}
