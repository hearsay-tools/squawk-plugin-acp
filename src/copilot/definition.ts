import { join } from 'node:path';
import {
  ACP_SESSION_FACTS,
  ACP_SESSION_SPEC_SUPPORT,
  SQUAWK_SIDE_SPEC_SUPPORT,
  defineRunner,
  productEnv,
} from '@hearsay-tools/squawk/plugin';
import { copilotLogo } from '../logos.ts';

import { withoutTokens } from './environment.ts';

export const override = () => productEnv('COPILOT_BIN') || undefined;
const hint = 'Install Copilot CLI on PATH or set HSQ_COPILOT_BIN.';
export const copilot = defineRunner({
  id: 'copilot',
  facts: {
    ...ACP_SESSION_FACTS,
    inputDelivery: {
      ...ACP_SESSION_FACTS.inputDelivery,
      mode: 'boundary',
      humanInputAtTurnEnd: 'always-held',
      via: 'session/prompt',
    },
    systemPromptOnResume: 'in-thread',
    skillTriggerMidTurn: false,
    skillUnknownName: 'silent',
    skillsSeenBySession: 'at-start',
    nativeAsk: 'answerable',
    nativePermission: 'in-turn',
    nativeSubagents: 'none',
    nativeTimerTool: null,
    childWork: 'none',
    hookEvents: 'none',
    costReport: 'cumulative',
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
    effort: { honored: false, reason: 'No verified effort option; pins refused' },
    squawkTools: { honored: true, via: 'private HTTP MCP bridge' },
    toolGrant: {
      honored: true,
      via: 'positive CLI tool list and correlated ACP permissions',
    },
    restrictCrossSessionMessaging: { honored: true, via: 'native messaging omitted from launch list' },
    minimal: { honored: false, reason: 'No verified minimal mode' },
    additionalDirectories: { honored: false, reason: 'No verified extra-root launch option' },
  },
  detection: {
    binary: 'copilot',
    binOverride: override,
    dryRun: 'unless-bin-override',
    availableHint: 'Copilot CLI',
    missingHint: hint,
  },
  cli: {
    interactive: false,
    terminalExecutable: { kind: 'path-name', name: 'copilot' },
    resumeArgs: () => '',
    installSource: null,
    openTarget: { label: 'Copilot', icon: 'bot' },
  },
  display: {
    displayName: 'Copilot',
    modelListName: 'Copilot',
    modelIdScope: 'own',
    pickerLabel: 'Copilot',
    pickerDescription: 'Copilot CLI over ACP',
    icon: 'bot',
    ...copilotLogo,
    installHint: hint,
    loginCommand: 'copilot login',
  },
  models: {
    catalogAtAdmission: false,
    known: [],
    retired: [],
    idMap: { nativeIdNamespace: 'copilot' },
    suggested: [{ id: '', label: 'auto', desc: 'Use the Copilot default model' }],
    loadSettings: async () => ({
      runner: 'copilot',
      async read() {
        return {};
      },
    }),
  },
  configFiles: { files: [], agentConfig: { label: 'Copilot', groups: [] } },
  accounts: {
    layout: { envVar: null, defaultBindsHome: false, stateFile: 'in-home' },
    dirMarkers: [],
    homeSlot: 'copilot',
    homeDir: (_env, home) => join(home, '.copilot'),
  },
  env: { allowPrefixes: [] },
  login: {
    statusArgs: [...withoutTokens, override() ?? 'copilot', '--version'],
    loginArgs: [...withoutTokens, override() ?? 'copilot', 'login'],
    installHint: hint,
    executable: () => '/usr/bin/env',
  },
  loadLogin: async () => (await import('./catalog.ts')).login,
  extraTools: ['AskUserQuestion', 'Skill'],
  mock: {
    toolGrantObservation: 'permission-policy',
    script: 'mock-acp.mjs',
    binEnv: 'HSQ_COPILOT_BIN',
    askResumeCases: [],
    scenarios: {},
  },
  loadAdapter: async () => new (await import('./runner.ts')).CopilotRunner(),
  loadModelCatalog: async () => (await import('./catalog.ts')).discoverModels,
  loadSkillCatalog: async () => (await import('./catalog.ts')).discoverSkills,
});
