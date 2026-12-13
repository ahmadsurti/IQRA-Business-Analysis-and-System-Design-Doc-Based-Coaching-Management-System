import { academicYearLabel, defaultYearBounds } from '@iqra/shared';

/** Start/end for the "new academic year" form: the year containing `today`, or the next one not created yet. */
export function suggestYearBounds(years: { label: string }[], today: string) {
  const taken = new Set(years.map((y) => y.label));
  let bounds = defaultYearBounds(today);
  while (taken.has(academicYearLabel(bounds.startsOn))) {
    bounds = defaultYearBounds(`${Number(bounds.startsOn.slice(0, 4)) + 1}-04-01`);
  }
  return bounds;
}
