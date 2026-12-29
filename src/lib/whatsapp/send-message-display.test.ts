import { describe, expect, it } from 'vitest';

import {
  appendUnusedTemplateParamsToDisplay,
  renderTemplateBodyForDisplay,
} from './send-message';

describe('template inbox display', () => {
  it('does not append unused params to the displayed body', () => {
    const body =
      'Hi {{1}},\nyour product order {{2}} is on its way.\nEnjoy the sweetness!';
    const params = ['Megha', 'CC1292', 'EK987654321IN'];
    const rendered = renderTemplateBodyForDisplay(body, params);
    expect(rendered).not.toContain('EK987654321IN');
    expect(appendUnusedTemplateParamsToDisplay(body, rendered, params)).toBe(
      rendered,
    );
  });

  it('does not duplicate when body already has {{3}}', () => {
    const body = 'Hi {{1}}, order {{2}}, tracking {{3}}.';
    const params = ['Megha', 'CC1292', 'EK987654321IN'];
    const rendered = renderTemplateBodyForDisplay(body, params);
    expect(
      appendUnusedTemplateParamsToDisplay(body, rendered, params),
    ).toBe(rendered);
  });
});
