import { describe, expect, it } from 'vitest';
import { splitLinks } from './linkify';

const texts = (s: string) => splitLinks(s).map((p) => p.text);
const links = (s: string) => splitLinks(s).filter((p) => p.href);

describe('splitLinks', () => {
  it('returns one text part when there is no link', () => {
    expect(splitLinks('Holiday on Monday.')).toEqual([{ at: 0, text: 'Holiday on Monday.' }]);
    expect(splitLinks('')).toEqual([]);
  });

  it('finds a link inside a sentence and keeps the text around it', () => {
    const parts = splitLinks('Join here https://meet.example.com/abc now');
    expect(parts).toEqual([
      { at: 0, text: 'Join here ' },
      { at: 10, text: 'https://meet.example.com/abc', href: 'https://meet.example.com/abc' },
      { at: 38, text: ' now' },
    ]);
  });

  it('keeps every character of the original, in order', () => {
    const s = 'a https://x.in/1, b (https://y.in/2) c';
    expect(texts(s).join('')).toBe(s);
  });

  it('leaves sentence punctuation outside the link', () => {
    const [link] = links('Read https://example.com/notes.');
    expect(link?.href).toBe('https://example.com/notes');
    expect(texts('Read https://example.com/notes.').at(-1)).toBe('.');
    expect(
      links('See https://example.com/a, then https://example.com/b!').map((l) => l.text),
    ).toEqual(['https://example.com/a', 'https://example.com/b']);
  });

  it('drops a closing bracket only when it has no opener', () => {
    expect(links('(see https://example.com/a)')[0]?.text).toBe('https://example.com/a');
    expect(links('https://en.example.org/wiki/Iqra_(film)')[0]?.text).toBe(
      'https://en.example.org/wiki/Iqra_(film)',
    );
  });

  it('accepts http as well as https, in any letter case', () => {
    expect(links('http://school.example/x')).toHaveLength(1);
    expect(links('HTTPS://Example.com')[0]?.href).toBe('https://example.com/');
  });

  it('never links anything that is not http(s)', () => {
    expect(links('javascript:alert(1)')).toHaveLength(0);
    expect(links('data:text/html,<script>alert(1)</script>')).toHaveLength(0);
    expect(links('ftp://example.com/file')).toHaveLength(0);
    expect(links('www.example.com')).toHaveLength(0);
  });

  it('treats a bare scheme as text', () => {
    expect(links('https:// is how links start')).toHaveLength(0);
  });

  it('keeps markup as plain text instead of interpreting it', () => {
    const s = '<img src=x onerror=alert(1)> https://example.com/ok';
    const parts = splitLinks(s);
    expect(parts[0]?.text).toBe('<img src=x onerror=alert(1)> ');
    expect(parts[0]?.href).toBeUndefined();
    expect(links(s)).toHaveLength(1);
  });

  it('does not let a quote or angle bracket extend a link into markup', () => {
    const [link] = links('<a href="https://example.com/x">click</a>');
    expect(link?.text).toBe('https://example.com/x');
  });

  it('preserves line breaks inside the text parts', () => {
    expect(texts('Line one\nLine two https://example.com/\nLine three')).toEqual([
      'Line one\nLine two ',
      'https://example.com/',
      '\nLine three',
    ]);
  });
});
