import { homedir } from 'node:os';
import {
  z,
  type ModelOption,
  type SkillCatalog,
  type SkillDiscoveryOptions,
} from '@hearsay-tools/squawk/plugin';
import { skillOutput, skillPathScope, skillProbe } from '@hearsay-tools/squawk/plugin/runtime';

const config = z.array(
  z.object({
    id: z.string(),
    currentValue: z.string().optional(),
    options: z.array(z.object({ value: z.string() })).optional(),
  }),
);
const suffix = /-(low|medium|high|xhigh|max)$/;
export function resolveModel(model: string | undefined, effort: string | undefined, offered: unknown) {
  const option = config.safeParse(offered).data?.find((o) => o.id === 'model');
  const base = model || option?.currentValue;
  const value = effort ? `${base?.replace(suffix, '')}-${effort}` : base;
  if (!base || !option?.options?.some((o) => o.value === value))
    throw new Error(`Devin model ${value} not offered for this account.`);
  return value;
}

const models = z.object({
  families: z.array(
    z.object({
      variants: z.array(
        z.object({ model_uid: z.string(), label: z.string(), description: z.string().nullish() }),
      ),
    }),
  ),
});
const skills = z.array(
  z.object({ name: z.string(), description: z.string().nullish(), base_dir: z.string().nullish() }),
);
async function probe(options: SkillDiscoveryOptions, args: string[]): Promise<unknown> {
  return skillProbe('devin', args, options, async (child) => JSON.parse(await skillOutput(child)));
}
export async function discoverModels(options: SkillDiscoveryOptions): Promise<ModelOption[]> {
  const result = models.parse(await probe(options, ['models', 'list', '--format', 'json']));
  return result.families.flatMap((family) =>
    family.variants.map((item) => ({
      id: item.model_uid,
      label: item.label,
      description: item.description ?? '',
    })),
  );
}
export async function discoverSkills(options: SkillDiscoveryOptions): Promise<SkillCatalog> {
  const result = skills.parse(await probe(options, ['skills', 'list', '--json']));
  return {
    skills: result.map(({ name, description, base_dir }) => ({
      id: name,
      name,
      description: description ?? '',
      scope: base_dir ? skillPathScope(base_dir, options.cwd, options.accountHome ?? homedir()) : 'other',
      ...(base_dir ? { path: base_dir } : {}),
    })),
    problems: [],
  };
}
