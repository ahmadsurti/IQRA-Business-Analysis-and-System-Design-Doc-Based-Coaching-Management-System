import type { CSSProperties } from 'react';

/** Entrance delay for the `.rise` class: style={stagger(i)}. */
export const stagger = (i: number) => ({ '--i': i }) as CSSProperties;
