# RIOT

**The anti-hype intelligence engine.** A CLI-first, OpenAI-compatible agent runtime built with Bun and TypeScript.

> Chaos is an input. Intelligence is output.

RIOT starts as a terminal-native coding agent. The CLI is the product surface; the kernel remains independent so the same capabilities can later power an API or desktop client.

## Requirements

- Bun 1.2+
- An OpenAI-compatible API endpoint and API key for model-backed chat

## Quick start

```sh
bun install
cp .env.example .env
# Edit .env and set OPENAI_API_KEY (and optionally OPENAI_BASE_URL / RIOT_MODEL)
bun run dev
```

Or run the CLI directly:

```sh
bun run src/index.ts
```

## Commands

```text
riot                 Start the interactive terminal
riot doctor          Check the local runtime and model configuration
riot models          Show the configured model endpoint and model
riot serve           Start the OpenAI-compatible HTTP API
riot --help          Show help
```

## Configuration

Environment variables are read from the process environment and, when available, a local `.env` file.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible API base URL |
| `OPENAI_API_KEY` | empty | API key |
| `RIOT_MODEL` | `gpt-4.1-mini` | Chat model |
| `RIOT_HOST` | `127.0.0.1` | API bind host |
| `RIOT_PORT` | `8787` | API port |

RIOT never requires a particular provider. Use any endpoint that implements the OpenAI Chat Completions contract. Provider-specific differences will be handled by adapters as the gateway matures.

## Current scope

This first slice delivers the CLI shell, typed configuration, provider connectivity, basic interactive chat, diagnostics, model listing, and a minimal OpenAI-compatible API surface. It is not AGI and does not yet execute autonomous code changes. Coding tools, approval gates, workspace isolation, persistent memory, and evaluations are planned next.

## Development

```sh
bun run check
bun test
bun run dev
```

## Design rules

- CLI first; no web dashboard prerequisite.
- OpenAI-compatible protocol first; provider lock-in never.
- Small kernel, explicit state, typed boundaries.
- No autonomous filesystem mutation in the initial release.
- Every future agent action must be auditable and permission-scoped.
