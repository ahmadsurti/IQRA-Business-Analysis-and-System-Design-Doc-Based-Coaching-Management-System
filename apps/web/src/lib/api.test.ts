import { describe, expect, it } from 'vitest';
import { ApiError, unwrap } from './api';

const res = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

describe('unwrap', () => {
  it('returns the body of a successful call', async () => {
    await expect(unwrap(res(200, { ok: true }))).resolves.toEqual({ ok: true });
  });
  it('throws ApiError with the server message and field errors', async () => {
    const err = await unwrap(
      res(422, {
        error: { code: 'VALIDATION', message: 'Check the form', fields: { phone: 'Invalid' } },
      }),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 422,
      code: 'VALIDATION',
      message: 'Check the form',
      fields: { phone: 'Invalid' },
    });
  });
  it('survives a non-JSON error body', async () => {
    const bad = Promise.resolve({
      ok: false,
      status: 502,
      json: async () => {
        throw new Error('not json');
      },
    });
    await expect(unwrap(bad)).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining('Something went wrong'),
    });
  });
  it('reports network failures as status 0', async () => {
    await expect(unwrap(Promise.reject(new TypeError('fetch failed')))).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK',
    });
  });
});
