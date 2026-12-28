import { z } from '@hearsay-tools/squawk/plugin';
import type { AcpAsk, AcpAskRefusal } from '@hearsay-tools/squawk/plugin/acp';

const field = z.object({
  type: z.literal('string'),
  title: z.string().optional(),
  description: z.string().optional(),
  oneOf: z.array(z.object({ const: z.string(), title: z.string().optional() })).optional(),
  enum: z.array(z.string()).optional(),
});
const schema = z.object({
  type: z.literal('object'),
  properties: z.record(z.string().regex(/^q\d+$/), field),
});

export function form(params: Record<string, unknown>, allowOther: boolean): AcpAsk | AcpAskRefusal {
  const parsed = schema.safeParse(params.requestedSchema);
  const fields = parsed.success ? Object.entries(parsed.data.properties) : [];
  if (!fields.length || fields.length > 3)
    return { refused: 'Unsupported form. Ask up to three text or choice questions.' };
  const rows = fields.map(([id, item], i) => {
    const choices =
      item.oneOf?.map((option) => ({ label: option.title ?? option.const, value: option.const })) ??
      item.enum?.map((value) => ({ label: value, value })) ??
      [];
    const question = item.title || item.description || String(params.message);
    const header = `Question ${i + 1}`;
    const allowFreeText = allowOther || !choices.length;
    return {
      choices,
      card: {
        id,
        header,
        question,
        allowFreeText,
        ...(choices.length ? { options: choices.map(({ label }) => ({ label })) } : {}),
      },
    };
  });
  if (
    rows.some(
      ({ choices, card }) =>
        card.question.length > 400 ||
        choices.length === 1 ||
        choices.length > 4 ||
        new Set(choices.map((c) => c.label)).size !== choices.length,
    )
  )
    return { refused: 'Form cannot be represented without losing choices.' };
  return {
    questions: rows.map((row) => row.card),
    answer(value) {
      if (typeof value !== 'string') return { action: 'cancel' };
      const content: Record<string, string> = {};
      for (const { choices, card } of rows) {
        const prefix = `${card.header}:`;
        const line = rows.length === 1 ? value : value.split('\n').find((line) => line.startsWith(prefix));
        const text = (line?.startsWith(prefix) ? line.slice(prefix.length) : line)?.trim();
        const match = choices.find((c) => c.label === text);
        if (!text || (!match && !card.allowFreeText)) return { action: 'cancel' };
        content[card.id] = match?.value ?? text;
      }
      return { action: 'accept', content };
    },
  };
}
