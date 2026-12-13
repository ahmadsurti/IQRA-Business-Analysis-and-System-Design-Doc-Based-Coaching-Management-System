import { todayIST } from '@iqra/shared';

/** The overview for a day. Today is the default, so it needs no query string. */
export const overviewPath = (date: string): string =>
  date === todayIST() ? '/attendance' : `/attendance?date=${date}`;

export const takePath = (batchId: string, date: string): string =>
  `/attendance/${batchId}?date=${date}`;
