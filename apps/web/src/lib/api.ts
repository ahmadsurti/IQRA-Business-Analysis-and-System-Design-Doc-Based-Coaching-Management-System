import type { ApiType } from '@iqra/server/app';
import type { ApiErrorBody } from '@iqra/shared';
import { hc } from 'hono/client';
import type { FieldValues, UseFormSetError } from 'react-hook-form';

/** End-to-end typed client: paths, bodies and responses are inferred from the server. */
export const api = hc<ApiType>('/api');

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

interface AnyResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
/** Success body type of a typed client call: the union of every JSON body it can return, minus the error envelope. */
type SuccessBody<R extends AnyResponse> = Exclude<Awaited<ReturnType<R['json']>>, ApiErrorBody>;

/** Awaits a typed client call, returns the JSON body, throws ApiError for any non-2xx. */
export async function unwrap<R extends AnyResponse>(request: Promise<R>): Promise<SuccessBody<R>> {
  let res: R;
  try {
    res = await request;
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      "Can't reach the server. Check your internet connection and try again.",
    );
  }
  if (!res.ok) {
    let body: Partial<ApiErrorBody> | null = null;
    try {
      body = (await res.json()) as Partial<ApiErrorBody>;
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(
      res.status,
      body?.error?.code ?? 'ERROR',
      body?.error?.message ?? 'Something went wrong. Please try again.',
      body?.error?.fields,
    );
  }
  return (await res.json()) as SuccessBody<R>;
}

export const errorMessage = (err: unknown): string =>
  err instanceof Error ? err.message : 'Something went wrong. Please try again.';

/** Copies server-side field errors (422) onto a react-hook-form instance. Returns true if any were applied. */
export function applyFieldErrors<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
): boolean {
  if (!(err instanceof ApiError) || !err.fields) return false;
  let any = false;
  for (const [field, message] of Object.entries(err.fields)) {
    if (field === '_') continue;
    setError(field as never, { type: 'server', message });
    any = true;
  }
  return any;
}

/** Download helper for CSV/PDF endpoints that are not JSON: uses the session cookie. */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`/api${path}`, { credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD', 'Could not download the file.');
  const cd = res.headers.get('content-disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(cd)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
