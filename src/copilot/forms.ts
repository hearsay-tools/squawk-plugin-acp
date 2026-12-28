import { z } from '@hearsay-tools/squawk/plugin';
import type { AcpAsk, AcpAskRefusal } from '@hearsay-tools/squawk/plugin/acp';
import { form } from '../shared/forms.ts';

// Validate keys before parsing the record: object parsers may silently discard __proto__.
const key = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const label = z
  .string()
  .min(1)
  .max(100)
  .refine((text) => text === text.trim() && !/[\r\n]/.test(text));
const schema = z.strictObject({
  type: z.literal('object'),
  properties: z.record(
    z.string(),
    z.strictObject({
      type: z.literal('string'),
      title: z.string().optional(),
      description: z.string().optional(),
      enum: z.array(label).min(2).max(4).optional(),
    }),
  ),
  required: z.array(z.string()).optional(),
  additionalProperties: z.literal(false).optional(),
});
export function copilotForm(params: Record<string, unknown>): AcpAsk | AcpAskRefusal {
  const refused = { refused: 'Unsupported Copilot question schema.' };
  const raw = params.requestedSchema as { properties?: unknown } | undefined;
  const keys = Object.keys(raw?.properties ?? {});
  if (
    !keys.length ||
    keys.length > 3 ||
    keys.some((k) => !key.test(k) || k in Object.prototype || k === 'prototype')
  )
    return refused;
  const parsed = schema.safeParse(raw);
  if (!parsed.success || parsed.data.required?.some((k) => !keys.includes(k))) return refused;
  const properties = Object.fromEntries(keys.map((k, i) => [`q${i}`, parsed.data.properties[k]]));
  const ask = form({ ...params, requestedSchema: { type: 'object', properties } }, false);
  if ('refused' in ask) return ask;
  return {
    questions: ask.questions,
    answer(value) {
      const answer = ask.answer(value) as { action: string; content?: Record<string, string> };
      if (!answer.content) return { action: 'cancel' };
      const content = Object.fromEntries(keys.map((k, i) => [k, answer.content![`q${i}`]]));
      return { action: 'accept', content };
    },
  };
}
