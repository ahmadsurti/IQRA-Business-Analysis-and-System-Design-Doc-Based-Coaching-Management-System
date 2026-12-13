import { useEffect } from 'react';
import { useBlocker } from 'react-router';

/** Warns before leaving a page with unsaved input (in-app navigation and tab close). */
export function useUnsavedGuard(
  dirty: boolean,
  message = 'You have unsaved changes. Leave without saving?',
) {
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(message)) blocker.proceed();
    else blocker.reset();
  }, [blocker, message]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}
