# Squawk ACP plugin

This package adds **Devin** (`devin`) to Squawk. It contains no CLI or model. The runner uses Squawk's public runner kit and unstable `plugin/acp` entry. `src/shared` holds ACP behavior only. `src/devin` owns the command, tool names, launch policy, metadata and wire extensions.

## Use

Use a POSIX host, Node 24.21 or later, and a Squawk main build with ACP startup checks, permission correlation and native forms (hearsay-tools/squawk#6121). **Stable Squawk 0.20.0 is too old** even though it shares the main build's base version. Install Devin CLI separately on `PATH` or set `HSQ_DEVIN_BIN` on the Squawk host. Check `devin auth status`; sign in with `devin auth login` if needed. The plugin does not read credentials or launch a login during setup.

From outside an agent task, run `hsq plugins install @hearsay-tools/squawk-plugin-acp` (or `hsq plugins install /absolute/path/to/squawk-plugin-acp` after a local build), review the trust prompt and restart Squawk. Select Devin in the task picker. A real prompt uses the selected account's credits. If the CLI is absent or signed out, the runner stays registered and the affected task fails; other runners do not depend on Devin. A signed-out CLI can complete initialization and still reject its first prompt.

The catalog comes from `devin models list --format json`; it can include models outside the current plan. Leave model and effort empty to use the CLI default. For a pin, the runner requires the requested model UID or effort variant among the session's offered options. `devin skills list --json` supplies skill triggers. Continue uses `session/load`, discards replayed events and sends current session instructions. A refused load opens a new session with the fallback brief. Stop cancels open forms, interrupts the prompt and lets Squawk reap the process tree. Token totals reflect the last inference of a turn, not an invoice.

## Tool policy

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

The lockfile is a development bootstrap. The required cockpit test needs Squawk's `startPluginTestCockpit({binDir})`, `startTask` and `cancelTask`. CI builds a fresh checkout of `hearsay-tools/squawk` main and installs its `--pack-only` snapshot before `npm run check`. It never publishes. Tests import `dist` (or `HSQ_PLUGIN_DIR/dist`), run a fake CLI and use selected scrubbed frames from Squawk's `docs/runners/devin-fixtures` for CLI 3000.18.13. No login, live model or browser is needed.

The fake CLI executes the generated hook commands. Live checks on Devin 3000.18.13 covered a native question, a write, Continue with the same session ID, a rejected shell permission, a blocked write on a read-only step and Stop during a command. Windows, named accounts, extra workspace roots, generic Squawk dry-run mocks and non-string native forms are not supported.
