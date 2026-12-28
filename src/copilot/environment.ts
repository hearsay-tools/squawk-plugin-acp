// buildChildEnv includes the host's gh handoff even with no provider prefixes.
// Copilot must use its own login, not silently select that GitHub identity.
const tokens = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
  'COPILOT_GITHUB_TOKEN',
];
export function loginEnv(env: NodeJS.ProcessEnv) {
  const clean = { ...env };
  for (const name of Object.keys(clean)) if (tokens.includes(name.toUpperCase())) delete clean[name];
  return clean;
}
// The provider status command inherits process.env before inspect() runs.
export const withoutTokens = tokens.flatMap((name) => ['-u', name]);
