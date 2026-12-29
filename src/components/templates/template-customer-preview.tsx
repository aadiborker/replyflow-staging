'use client';

import {
  Copy,
  ExternalLink,
  FileText,
  Phone,
  Reply,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { fillTemplateVariables } from '@/lib/template-format';
import { orderTemplateButtons } from '@/lib/whatsapp/template-validators';
import { WhatsAppFormattedText } from '@/components/whatsapp/formatted-text';
import type { TemplateButton } from '@/types';

export type PreviewHeaderFormat =
  | 'none'
  | 'text'
  | 'image'
  | 'video'
  | 'document';

export interface TemplateCustomerPreviewProps {
  headerFormat: PreviewHeaderFormat;
  headerContent?: string;
  headerSample?: string;
  headerMediaUrl?: string;
  bodyText: string;
  bodySamples?: string[];
  footerText?: string;
  buttons?: TemplateButton[];
}

function ButtonIcon({ type }: { type: TemplateButton['type'] }) {
  const className = 'size-3.5 shrink-0';
  switch (type) {
    case 'URL':
      return <ExternalLink className={className} />;
    case 'PHONE_NUMBER':
      return <Phone className={className} />;
    case 'COPY_CODE':
      return <Copy className={className} />;
    default:
      return <Reply className={className} />;
  }
}

function buttonLabel(button: TemplateButton): string {
  const label = button.text.trim();
  if (label) return label;
  if (button.type === 'COPY_CODE') return 'Copy code';
  if (button.type === 'PHONE_NUMBER') return 'Call';
  if (button.type === 'URL') return 'Visit website';
  return 'Reply';
}

export function TemplateCustomerPreview({
  headerFormat,
  headerContent,
  headerSample,
  headerMediaUrl,
  bodyText,
  bodySamples,
  footerText,
  buttons,
}: TemplateCustomerPreviewProps) {
  const t = useTranslations('Settings.templates');
  const filledHeader = fillTemplateVariables(
    headerContent ?? '',
    headerSample ? [headerSample] : undefined,
  );
  const filledBody = fillTemplateVariables(bodyText, bodySamples);
  const orderedButtons = buttons?.length ? orderTemplateButtons(buttons) : [];
  const mediaUrl = headerMediaUrl?.trim() ?? '';
  const hasMediaHeader =
    headerFormat === 'image' ||
    headerFormat === 'video' ||
    headerFormat === 'document';

  return (
    <div className="rounded-2xl bg-[#efeae2] px-4 py-5">
      <p className="mb-3 text-center text-[11px] text-[#667781]">
        {t('previewPhoneHint')}
      </p>
      <div className="mx-auto w-full max-w-[280px] overflow-hidden rounded-lg bg-white text-[#111b21] shadow-sm">
        {headerFormat === 'image' && mediaUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaUrl}
            alt={t('previewHeaderImage')}
            className="max-h-44 w-full object-cover"
          />
        ) : null}
        {headerFormat === 'video' && mediaUrl ? (
          <video
            src={mediaUrl}
            className="max-h-44 w-full bg-black object-cover"
            controls
            muted
            playsInline
          />
        ) : null}
        {headerFormat === 'document' ? (
          <div className="flex items-center gap-2 border-b border-black/10 px-3 py-2.5 text-sm">
            <FileText className="size-4 shrink-0 text-[#027eb5]" />
            <span className="truncate">
              {mediaUrl ? mediaUrl.split('/').pop() : t('previewHeaderDocument')}
            </span>
          </div>
        ) : null}
        {hasMediaHeader && !mediaUrl && headerFormat !== 'document' ? (
          <div className="flex h-28 items-center justify-center bg-black/5 text-xs text-[#8696a0]">
            {headerFormat === 'video'
              ? t('previewHeaderVideo')
              : t('previewHeaderImage')}
          </div>
        ) : null}

        <div className="px-3 py-2.5">
          {headerFormat === 'text' && filledHeader ? (
            <p className="mb-1 whitespace-pre-wrap break-words text-sm font-semibold">
              <WhatsAppFormattedText text={filledHeader} />
            </p>
          ) : null}
          {filledBody ? (
            <p className="whitespace-pre-wrap break-words text-sm leading-5">
              <WhatsAppFormattedText text={filledBody} />
            </p>
          ) : (
            <p className="text-sm text-[#8696a0]">{t('previewEmptyBody')}</p>
          )}
          {footerText?.trim() ? (
            <p className="mt-1.5 break-words text-[11px] text-[#8696a0]">
              {footerText.trim()}
            </p>
          ) : null}
        </div>

        {orderedButtons.length > 0 ? (
          <div className="flex flex-col border-t border-black/10">
            {orderedButtons.map((button, index) => (
              <div
                key={`${button.type}-${index}`}
                className="flex items-center justify-center gap-1.5 border-t border-black/10 px-3 py-2 text-sm font-medium text-[#027eb5] first:border-t-0"
              >
                <ButtonIcon type={button.type} />
                <span className="truncate">{buttonLabel(button)}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
