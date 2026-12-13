import type { CSSProperties } from 'react';

/** Entrance delay for the `.rise` class: style={stagger(i)}. Capped so a long list never makes people wait. */
export const stagger = (i: number) => ({ '--i': Math.min(i, 8) }) as CSSProperties;
