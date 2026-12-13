import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '@/lib/api';
import { disablePush, enablePush, getPushStatus, type PushStatus } from '@/lib/pwa';
import { useToast } from '@/ui';

export const PUSH_KEY = ['push', 'status'] as const;

/**
 * Notification state of this device, shared by the Account card and Home's nudge so turning it on in
 * one place updates the other. It refetches when the person comes back from browser settings.
 */
export function usePush() {
  const qc = useQueryClient();
  const toast = useToast();
  const status = useQuery({ queryKey: PUSH_KEY, queryFn: getPushStatus, retry: false });
  const set = (s: PushStatus) => qc.setQueryData(PUSH_KEY, s);

  const enable = useMutation({
    mutationFn: enablePush,
    onSuccess: (s) => {
      set(s);
      if (s === 'on') toast.success('Notifications are on for this device.');
      else if (s === 'denied')
        toast.info(
          'Notifications are blocked in your browser settings. Your Account page explains how to allow them.',
        );
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const disable = useMutation({
    mutationFn: disablePush,
    onSuccess: () => {
      set('off');
      toast.success('Notifications are off for this device.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return { status, enable, disable };
}
