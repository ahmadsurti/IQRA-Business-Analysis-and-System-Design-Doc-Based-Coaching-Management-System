import { useQuery } from '@tanstack/react-query';

export interface PublicInstitute {
  name: string;
  tagline: string | null;
}

const FALLBACK: PublicInstitute = { name: 'IQRA', tagline: null };

/** The name and tagline shown before sign-in. Never blocks the page: falls back to "IQRA". */
export function usePublicInstitute(): PublicInstitute {
  const { data } = useQuery({
    queryKey: ['institute', 'public'],
    queryFn: async (): Promise<PublicInstitute> => {
      const res = await fetch('/api/institute/public');
      if (!res.ok) return FALLBACK;
      return (await res.json()) as PublicInstitute;
    },
    staleTime: 10 * 60_000,
    retry: 1,
  });
  return data ?? FALLBACK;
}

/** True when an APK is actually hosted at /downloads/iqra.apk (the SPA fallback would answer 200 with HTML, so check the type). */
export function useApkAvailable(): boolean {
  const { data } = useQuery({
    queryKey: ['apk-available'],
    queryFn: async () => {
      try {
        const res = await fetch('/downloads/iqra.apk', { method: 'HEAD' });
        const type = res.headers.get('content-type') ?? '';
        return res.ok && !type.includes('text/html');
      } catch {
        return false;
      }
    },
    staleTime: 10 * 60_000,
    retry: false,
  });
  return data === true;
}
