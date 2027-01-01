import { join } from 'node:path';
import {
  ACP_SESSION_FACTS,
  ACP_SESSION_SPEC_SUPPORT,
  SQUAWK_SIDE_SPEC_SUPPORT,
  defineRunner,
  productEnv,
  type RunnerLoginStatus,
} from '@hearsay-tools/squawk/plugin';
import { devinLogo } from '../logos.ts';

export const override = () => productEnv('DEVIN_BIN') || undefined;
const hint = 'Install Devin CLI on PATH or set HSQ_DEVIN_BIN.';
const login: RunnerLoginStatus = {
  parse({ stdout, stderr, exitCode, timedOut, errorCode }) {
    if (timedOut || errorCode) return null;
    if (
      /not (?:logged|signed) in|logged out|signed out|not authenticated|please log in/i.test(
        `${stdout}\n${stderr}`,
      )
    )
      return 'disconnected';
    return exitCode === 0 && stdout.trim() ? 'connected' : null;
  },
};

export const devin = defineRunner({
  id: 'devin',
  facts: {
    ...ACP_SESSION_FACTS,
    inputDelivery: { ...ACP_SESSION_FACTS.inputDelivery, humanInputAtTurnEnd: 'held-when-late' },
    systemPromptOnResume: 'in-thread',
    skillTriggerMidTurn: true,
    skillUnknownName: 'error',
    skillsSeenBySession: 'live',
    nativeAsk: 'answerable',
    nativePermission: 'after-turn',
    nativeSubagents: 'turn-held',
    nativeTimerTool: null,
    childWork: 'nested',
    hookEvents: 'reported',
    costReport: 'per-turn',
    claudeModelAliases: false,
  },
  specSupport: {
    ...SQUAWK_SIDE_SPEC_SUPPORT,
    ...ACP_SESSION_SPEC_SUPPORT,
    systemPrompt: { honored: true, via: 'prepend on new sessions; session/load preserves it' },
    resumeFallbackSystemPrompt: { honored: true, via: 'prepend on replacement' },
    sessionId: { honored: true, via: 'session/load uses the saved native id' },
    resume: { honored: true, via: 'session/load with replay suppression' },
    cwd: { honored: true, via: 'process and ACP session cwd' },
    env: { honored: true, via: 'curated buildChildEnv' },
    effort: { honored: true, via: 'offered model UID variant' },
    squawkTools: { honored: true, via: 'private HTTP MCP bridge' },
    toolGrant: {
      honored: true,
      via: 'native deny rules, required PreToolUse policy and correlated ACP permissions',
    },
    restrictCrossSessionMessaging: { honored: false, reason: 'No separate cross-session tool observed' },
    minimal: { honored: false, reason: 'No verified minimal mode' },
    additionalDirectories: { honored: false, reason: 'No verified extra-root launch option' },
  },
  detection: {
    binary: 'devin',
    binOverride: override,
    dryRun: 'unless-bin-override',
    availableHint: 'Devin CLI',
    missingHint: hint,
  },
  cli: {
    interactive: false,
    terminalExecutable: { kind: 'path-name', name: 'devin' },
    resumeArgs: () => '',
    installSource: null,
    openTarget: { label: 'Devin', icon: 'bot' },
  },
  display: {
    displayName: 'Devin',
    modelListName: 'Devin',
    modelIdScope: 'own',
    pickerLabel: 'Devin',
    pickerDescription: 'Devin CLI over ACP',
    icon: 'bot',
    ...devinLogo,
    installHint: hint,
    loginCommand: 'devin auth login',
  },
  models: {
    catalogAtAdmission: false,
    known: [],
    retired: [],
    idMap: { nativeIdNamespace: 'devin' },
    suggested: [{ id: '', label: 'auto', desc: 'Use the Devin default model' }],
    loadSettings: async () => ({
      runner: 'devin',
      async read() {
        return {};
      },
    }),
  },
  configFiles: { files: [], agentConfig: { label: 'Devin', groups: [] } },
  accounts: {
    layout: { envVar: null, defaultBindsHome: false, stateFile: 'in-home' },
    dirMarkers: [],
    homeSlot: 'devin',
    homeDir: (env, home) => join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'devin'),
  },
  env: { allowPrefixes: ['DEVIN_MODEL', 'WINDSURF_API_KEY'] },
  login: {
    statusArgs: ['auth', 'status'],
    loginArgs: ['auth', 'login'],
    installHint: hint,
    executable: () => override() ?? 'devin',
  },
  loadLogin: async () => login,
  extraTools: ['AskUserQuestion', 'Skill', 'Agent', 'TodoWrite'],
  mock: {
    toolGrantObservation: 'permission-policy',
    script: 'mock-acp.mjs',
    binEnv: 'HSQ_DEVIN_BIN',
    askResumeCases: [],
    scenarios: {},
  },
  loadAdapter: async () => new (await import('./runner.ts')).DevinRunner(),
  loadModelCatalog: async () => (await import('./catalog.ts')).discoverModels,
  loadSkillCatalog: async () => (await import('./catalog.ts')).discoverSkills,
});
