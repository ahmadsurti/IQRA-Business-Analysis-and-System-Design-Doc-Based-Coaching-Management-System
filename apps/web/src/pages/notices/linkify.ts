/** A run of plain text, or a link. `at` is the offset in the source text, so it doubles as a stable React key. */
export interface Part {
  at: number;
  text: string;
  /** Set only on links, and only ever http(s). */
  href?: string;
}

const URL_RE = /https?:\/\/[^\s<>"']+/gi;

const count = (s: string, ch: string) => s.split(ch).length - 1;

/** Sentence punctuation after a link is not part of it; a closing bracket is only when it has no opener. */
function trimUrl(url: string): string {
  let u = url;
  while (/[.,;:!?]$/.test(u) || (u.endsWith(')') && count(u, ')') > count(u, '('))) {
    u = u.slice(0, -1);
  }
  return u;
}

/**
 * Splits notice text into plain runs and http(s) links. It returns data, never markup: the caller renders
 * text as React text nodes and links as <a>, so nothing in a notice can inject HTML or a javascript: URL.
 */
export function splitLinks(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    let href: string;
    try {
      href = new URL(url).href;
    } catch {
      continue; // "https://" with nothing after it: leave it as text
    }
    if (m.index > last) parts.push({ at: last, text: text.slice(last, m.index) });
    parts.push({ at: m.index, text: url, href });
    last = m.index + url.length;
  }
  if (last < text.length) parts.push({ at: last, text: text.slice(last) });
  return parts;
}
