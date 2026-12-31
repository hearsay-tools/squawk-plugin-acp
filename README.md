# Squawk ACP plugin

Run **Devin** (`devin`) or **GitHub Copilot** (`copilot`) from the Squawk cockpit. Both use the local CLI over ACP. The package includes neither CLI nor a model. Install and sign in to just the CLI you want to use.

## Install

Use a POSIX host, Node 24.21 or later and a Squawk build with the startup checks in hearsay-tools/squawk#6121, such as stable 0.21.0. **Stable Squawk 0.20.0 is too old.**

From outside an agent task, run `hsq plugins install @hearsay-tools/squawk-plugin-acp`, review the trust prompt and restart Squawk. For a local build, use `hsq plugins install /absolute/path/to/squawk-plugin-acp` instead. Version 0.1.0 provides Devin only. For both runners use 0.2.1 or later. Version 0.2.0 does not install on Squawk 0.21.

Choose the runner in the task picker. A real prompt uses the selected account's credits. If one CLI is absent or signed out, the other runner does not need it. A signed-out CLI can complete initialization and still reject a task. Sign in outside Squawk, not in a task prompt.

## GitHub Copilot

Install GitHub Copilot CLI on `PATH` or set `HSQ_COPILOT_BIN` on the host. Run `copilot login` before starting Squawk. Leave the model and effort unset to use the CLI defaults. The recorded CLI offered only Auto and rejected explicit reasoning effort for it.

New messages wait until the current turn ends: sending a second ACP prompt immediately would interrupt the first. Continue loads the saved session without showing its old messages twice. Token counts are changes in the CLI's cumulative usage within one session, not a price or the context window size.

### Copilot tool policy

Copilot can read files without asking for permission. The runner therefore restricts available tools at launch, not just when the CLI asks for approval. It omits native delegation and only lists the active Squawk bridge tools for the task. If the task grants shell access but requires a command prefix list, the runner refuses to start: it cannot enforce those prefixes on commands that bypass approval. It also refuses an empty tool list rather than risk enabling the CLI defaults.

When Copilot asks for shell approval, the adapter matches a simple command to the original tool call. It rejects compound commands, redirects and ambiguous inputs rather than guessing what to approve. A tool on the launch list may still be unavailable to a model.

These limits control tool availability, not filesystem access within a tool. Use an isolated workspace for untrusted tasks.

## Devin

Install Devin CLI on `PATH` or set `HSQ_DEVIN_BIN` on the Squawk host. Check `devin auth status`; sign in with `devin auth login` if needed.

The catalog comes from `devin models list --format json`; it can include models outside the current plan. Leave model and effort empty to use the CLI default. For a pin, the runner requires the requested model UID or effort variant among the session's offered options. `devin skills list --json` supplies skill triggers. Continue uses `session/load`, discards replayed events and sends current session instructions. A refused load opens a new session with the fallback brief. Stop cancels open forms, interrupts the prompt and lets Squawk reap the process tree. Token totals reflect the last inference of a turn, not an invoice.

### Devin tool policy

Each process runs `devin --config <private file> acp --process-model in-process`. The runner creates a private directory per session. It does not install hooks into a project or the user's home. Squawk removes the directory at exit.

- Native deny rules cover withheld operations, including writes that do not ask for approval. A `PreToolUse` command checks the grant and shell prefixes for parent and child tools. For a listed grant it rejects unknown tools. It exits 2 on denial or invalid input. Devin can return from `session/new` before `SessionStart` finishes. The runner waits up to three seconds for a receipt matching the opened session ID. No matching receipt means **no prompt**.
- Squawk correlates sparse permission requests with the original call. Child calls to the Squawk MCP server cannot use the trusted parent path. Devin hook input does not identify the caller, so the launch disables native delegation when the parent has Squawk tools. Without that bridge, delegation requires `Agent` or `run_subagent` on a listed grant. Child text does not enter the parent answer.
- These are tool limits, not OS isolation. An unrestricted shell can run arbitrary programs. Use a trusted CLI and workspace. Do not rely on a hook to protect against a hostile host, a competing hook that rewrites arguments, or a CLI that ignores hook failures. The CLI treats hook timeouts as non-blocking. Use worker isolation for untrusted work.

## Build and verification

```sh
npm ci
npm install --no-save /path/to/squawk/snapshot-artifacts/cezar.tgz
npm run typecheck
npm run build
npm run check:package
squeal start
squeal run --all --force --wait 60000
```

The plugin uses Squawk's public runner kit and unstable `plugin/acp` entry. `src/shared` holds common ACP behavior. Each runner owns its launch policy, tool names and wire extensions under `src/devin` or `src/copilot`.

The lockfile is a development bootstrap. The required cockpit test needs Squawk's `startPluginTestCockpit({binDir})`, `startTask` and `cancelTask`. CI builds a fresh checkout of `hearsay-tools/squawk` main and installs its `--pack-only` snapshot before `npm run check`. It never publishes. Tests import `dist` (or `HSQ_PLUGIN_DIR/dist`), run a fake CLI and use selected scrubbed frames from Squawk's `docs/runners/devin-fixtures` (3000.18.13) and `docs/runners/copilot-fixtures` (1.0.129). No login, live model or browser is needed.

The fake CLI executes the generated hook commands. Live checks on Devin 3000.18.13 covered a native question, a write, Continue with the same session ID, a rejected shell permission, a blocked write on a read-only step and Stop during a command. Live checks on Copilot 1.0.129 covered a native question, Continue with recall in the same session, a read-only task, rejecting a directory creation, Stop during a running command and the Squawk report and completion tools. A compound shell write was refused and the model did not use a native file creation tool.

Windows, named accounts, extra workspace roots, generic Squawk dry-run mocks and non-string native forms are not supported.

## Release

1. Merge a pull request that sets the new version in `package.json` and in `package-lock.json`.
2. Push the tag `v<version>` on that commit of `main`.
3. The release workflow builds, tests and packs the plugin. The owner approves the environment `npm`. Then the workflow publishes that exact file with npm trusted publishing. There is no npm token.

npm trusts the workflow file `release.yml` with the environment `npm`. Keep both names.
