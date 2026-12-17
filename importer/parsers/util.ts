import { XMLParser } from 'fast-xml-parser';

export const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  cdataPropName: false,
  trimValues: true,
  // Feeds with one item still come back as an array.
  isArray: (name) => name === 'entry' || name === 'item',
});

/** Text content of a node that may be a string, a number or {#text}. */
export function text(node: unknown): string | null {
  if (node == null) return null;
  if (typeof node === 'string') return node.trim() || null;
  if (typeof node === 'number') return String(node);
  if (typeof node === 'object' && '#text' in (node as object)) {
    return text((node as Record<string, unknown>)['#text']);
  }
  return null;
}

export function date(value: unknown): Date | null {
  const s = text(value);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function money(value: unknown): number | null {
  const s = text(value);
  if (!s) return null;
  const n = Number(s.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Feeds sometimes double-encode entities (&amp;amp;). Decode the common ones. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}
