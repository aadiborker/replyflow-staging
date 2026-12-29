import type { MessageTemplate } from '@/types';

export const TEMPLATE_UNAVAILABLE_MESSAGE = 'This template is disabled or archived in Settings.';

export function isTemplateUnavailable(template?: Pick<MessageTemplate, 'availability'> | null): boolean {
  return template?.availability === 'disabled' || template?.availability === 'archived';
}
