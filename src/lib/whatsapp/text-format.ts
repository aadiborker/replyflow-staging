/**
 * WhatsApp in-message formatting (same markers Meta applies on the phone):
 *   *bold*   _italic_   ~strikethrough~   ```monospace```
 *
 * Markers must hug the text (no space after the opener or before the closer).
 * Unmatched markers stay literal.
 */

export type WhatsAppInlineStyle = 'bold' | 'italic' | 'strike' | 'code';

export type WhatsAppTextNode =
  | { type: 'text'; value: string }
  | { type: WhatsAppInlineStyle; children: WhatsAppTextNode[] };

const MARKERS: Array<{ open: string; close: string; style: WhatsAppInlineStyle }> = [
  { open: '```', close: '```', style: 'code' },
  { open: '*', close: '*', style: 'bold' },
  { open: '_', close: '_', style: 'italic' },
  { open: '~', close: '~', style: 'strike' },
];

function startsWithMarker(text: string, index: number, marker: string): boolean {
  return text.startsWith(marker, index);
}

function isFormattableInner(inner: string): boolean {
  return inner.length > 0 && inner === inner.trim();
}

function findClose(
  text: string,
  from: number,
  close: string,
): number {
  return text.indexOf(close, from);
}

function parseRange(text: string, start: number, end: number): WhatsAppTextNode[] {
  const nodes: WhatsAppTextNode[] = [];
  let i = start;
  let plainStart = start;

  const flushPlain = (upto: number) => {
    if (upto > plainStart) {
      nodes.push({ type: 'text', value: text.slice(plainStart, upto) });
    }
  };

  while (i < end) {
    let matched = false;
    for (const marker of MARKERS) {
      if (!startsWithMarker(text, i, marker.open)) continue;
      const innerStart = i + marker.open.length;
      if (innerStart >= end) continue;
      const closeAt = findClose(text, innerStart, marker.close);
      if (closeAt === -1 || closeAt >= end) continue;
      const inner = text.slice(innerStart, closeAt);
      if (!isFormattableInner(inner)) continue;

      flushPlain(i);
      const children =
        marker.style === 'code'
          ? ([{ type: 'text', value: inner }] satisfies WhatsAppTextNode[])
          : parseRange(inner, 0, inner.length);
      nodes.push({ type: marker.style, children });
      i = closeAt + marker.close.length;
      plainStart = i;
      matched = true;
      break;
    }
    if (!matched) i += 1;
  }

  flushPlain(end);
  return nodes;
}

export function parseWhatsAppText(text: string): WhatsAppTextNode[] {
  if (!text) return [];
  return parseRange(text, 0, text.length);
}

/** Flatten for tests and plain-text consumers (markers stripped). */
export function stripWhatsAppFormatting(text: string): string {
  const walk = (nodes: WhatsAppTextNode[]): string =>
    nodes
      .map((node) =>
        node.type === 'text' ? node.value : walk(node.children),
      )
      .join('');
  return walk(parseWhatsAppText(text));
}
