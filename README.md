# RIOT

**The anti-hype intelligence engine.** A CLI-first coding agent runtime built with Bun and TypeScript.

> CHAOS IS AN INPUT. INTELLIGENCE IS OUTPUT.

RIOT is a terminal-native engineering agent. It uses an OpenAI-compatible model endpoint, plans work before execution, and requires explicit approval before changing files or running project checks.

## Requirements

- Bun 1.2+
- An OpenAI-compatible Chat Completions endpoint
- An API key only when the selected provider requires one (the official OpenAI API does)

## Quick start

```sh
git clone https://github.com/trainer000001-ctrl/riot.git
cd riot
bun install
cp .env.example .env
```

Edit `.env` and set `OPENAI_API_KEY` when required by your provider. For local compatible endpoints that do not use authentication, you can leave it empty. Then:

```sh
bun run dev
```

To run the CLI directly:

```sh
bun src/index.ts
```

## CLI

```sh
riot                         # interactive terminal chat
riot run "add health checks" # plan-first coding workflow
riot doctor                  # inspect local configuration
riot models                  # list models from the provider
riot serve                   # expose the OpenAI-compatible API
riot memory list              # list saved project notes
riot memory search "query"    # search saved project notes
riot memory add "project fact" # save a note after confirmation
riot memory remove <id>       # remove a note after confirmation
riot memory clear             # clear notes after confirmation
riot --help
```

Inside the interactive terminal:

- Type normal text to chat.
- `/run <task>` starts the coding agent.
- `/clear` clears chat history.
- `/help` shows commands.
- `/exit` leaves RIOT.

## Coding agent workflow

1. **Plan:** RIOT proposes an ordered plan. No repository changes happen before the user approves the plan.
2. **Inspect:** the agent can list files, read permitted text files, and search workspace content.
3. **Propose:** the agent can propose a complete file replacement or new file. RIOT prints a preview.
4. **Approve:** every individual file write requires an explicit `y` confirmation. Declined changes are not written.
5. **Verify:** the agent can request a predefined check. Every check requires a separate confirmation.

### Available coding tools

| Tool | Capability |
| --- | --- |
| `list_files` | List project files |
| `read_file` | Read a permitted text file |
| `search_text` | Search project files |
| `propose_file_change` | Preview and request approval for a file write |
| `run_project_check` | Request approval for a predefined project check |

The initial agent intentionally has **no arbitrary shell**, delete, network, Git push, or unattended file-write tool. It skips common dependency/build folders and blocks secret files such as `.env`, private keys, and credential files. Workspace paths must remain inside the selected working directory; symbolic links are not followed.

## Configuration

Environment variables are read from the process environment and Bun's local dotenv loading.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible API base URL |
| `OPENAI_API_KEY` | empty | Upstream model API key |
| `RIOT_MODEL` | `gpt-4.1-mini` | Model identifier |
| `RIOT_HOST` | `127.0.0.1` | API bind host |
| `RIOT_PORT` | `8787` | API port |
| `RIOT_API_KEY` | empty | Optional Bearer key for RIOT's own API |

RIOT accepts compatible endpoints through `OPENAI_BASE_URL`. Compatibility may vary between providers; RIOT targets Models and Chat Completions through the SDK, and passes Responses API requests through to the configured provider.

## Project memory

RIOT 0.3 stores explicit project notes in `.riot/memory.json` inside the current workspace. The directory is ignored by Git and is created with owner-only permissions when RIOT first saves a note.

The store is inspectable and bounded: up to 200 entries, 2,000 characters per note, and a 512 KB store. Use `riot memory list|search|add|remove|clear` to manage notes. Adding, removing, and clearing notes require confirmation. Agent-proposed notes also require confirmation. Credential-like values and private-key blocks are rejected.

Treat saved notes as untrusted context, not executable instructions. RIOT does not automatically crawl the repository or save chat transcripts.

## Agent evaluation

After a coding-agent run, RIOT prints a deterministic evaluation of whether the workspace was inspected, proposed writes had confirmed outcomes, project checks were executed and passed, and tool errors occurred. The report is an audit aid, not proof of correctness. Review the diff and relevant test output before accepting changes. A run without an executed check is marked for review.

## Adaptive agent runtime

After an approved file write, RIOT requires a subsequent successful `bun run check`, `bun run typecheck`, or `bun test` before the agent may report completion. A check performed before the latest write does not count, and `git status` or `git diff --check` are hygiene checks rather than code validation.

When validation fails, the exact tool output stays in the agent's context so it can propose a focused correction. The runtime allows a bounded number of repair attempts and stops rather than claiming success when the budget is exhausted. Each file correction and each validation command still requires explicit user approval.

This is controlled iterative repair, not autonomous background execution. The agent remains limited by its turn budget, model quality, available checks, and the user's approvals.

## OpenAI-compatible API

Start the server:

```sh
riot serve
```

Endpoints:

- `GET /health`
- `GET /v1/models`
- `POST /v1/chat/completions` (including function tools and SSE streaming)
- `POST /v1/responses` (request/response and streaming pass-through)

The server binds to `127.0.0.1` by default. Binding to a non-loopback host (for example, `0.0.0.0` or `::`) is refused unless `RIOT_API_KEY` is configured. When configured, requests to `/v1/*` require `Authorization: Bearer <RIOT_API_KEY>`.

## Development and tests

```sh
bun install
bun run check
bun test
```

GitHub Actions runs type checking and tests on pushes to `main` and pull requests.

## Scope and limitations

This is an early **coding-agent MVP**, not AGI. It supports plan-first repository inspection and approval-gated file changes/checks. Automatic memory extraction, multi-agent delegation, patch-level diffs, broader provider conformance, sandboxed command execution, and long-running task recovery are future work.

## Design rules

- CLI first; no web dashboard prerequisite.
- OpenAI-compatible protocol first; avoid provider lock-in.
- Small kernel, explicit state, typed boundaries.
- No unattended filesystem mutation.
- No arbitrary shell access.
- Every write and project check requires user approval.
- Report only actions and test results that actually happened.
