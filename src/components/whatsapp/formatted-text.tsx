import type { ReactNode } from 'react';
import {
  parseWhatsAppText,
  type WhatsAppTextNode,
} from '@/lib/whatsapp/text-format';

function renderNodes(nodes: WhatsAppTextNode[], keyPrefix: string): ReactNode {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === 'text') return <span key={key}>{node.value}</span>;
    const children = renderNodes(node.children, key);
    switch (node.type) {
      case 'bold':
        return (
          <strong key={key} className="font-bold">
            {children}
          </strong>
        );
      case 'italic':
        return <em key={key}>{children}</em>;
      case 'strike':
        return <s key={key}>{children}</s>;
      case 'code':
        return (
          <code key={key} className="rounded bg-black/5 px-1 font-mono text-[0.9em]">
            {children}
          </code>
        );
    }
  });
}

export function WhatsAppFormattedText({ text }: { text: string }) {
  return <>{renderNodes(parseWhatsAppText(text), 'wa')}</>;
}
