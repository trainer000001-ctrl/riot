import * as readline from "node:readline";
import { loadConfig } from "./config.ts";
import { sendChat } from "./chat.ts";
import { createModelClient, listModels } from "./model.ts";
import { startServer } from "./server.ts";
import { printBanner } from "./banner.ts";

const HELP = `
RIOT — terminal-native intelligence engine

Usage:
  riot                 Start interactive terminal
  riot doctor          Check runtime and configuration
  riot models          List models from configured endpoint
  riot serve           Start OpenAI-compatible API server
  riot --help          Show this help

Environment:
  OPENAI_BASE_URL      OpenAI-compatible API base URL
  OPENAI_API_KEY       Provider API key
  RIOT_MODEL           Chat model (default: gpt-4.1-mini)
  RIOT_HOST            API host (default: 127.0.0.1)
  RIOT_PORT            API port (default: 8787)
`.trim();

export async function runCLI(args: string[]): Promise<void> {
  const command = args[0];
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(HELP);
    return;
  }

  const config = loadConfig();

  if (command === "doctor") {
    console.log("RIOT DOCTOR");
    console.log(`  Bun:      ${typeof Bun !== "undefined" ? Bun.version : "not detected"}`);
    console.log(`  Model:    ${config.model}`);
    console.log(`  API URL:  ${config.baseURL}`);
    console.log(`  API key:  ${config.apiKey ? "configured" : "missing"}`);
    console.log(`  Server:   ${config.host}:${config.port}`);
    if (!config.apiKey) {
      console.log("\n  ACTION: Add OPENAI_API_KEY to .env before using model commands.");
    }
    return;
  }

  if (command === "models") {
    const models = await listModels(config);
    console.log(`Models at ${config.baseURL}:`);
    for (const model of models) console.log(`  • ${model}`);
    return;
  }

  if (command === "serve") {
    await startServer(config);
    return;
  }

  if (command && !["chat", "run"].includes(command)) {
    console.error(`Unknown command: ${command}\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }

  await interactiveChat();
}

async function interactiveChat(): Promise<void> {
  const config = loadConfig();
  printBanner();
  console.log(`  MODEL      ${config.model}`);
  console.log(`  ENDPOINT   ${config.baseURL}`);
  console.log(`  MODE       INTERACTIVE CHAT`);
  console.log("\nType /help for commands, /exit to leave.\n");

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "riot > ",
    terminal: true,
  });

  let client: ReturnType<typeof createModelClient> | undefined;
  const history: import("openai").default.Chat.Completions.ChatCompletionMessageParam[] = [];

  rl.prompt();
  for await (const raw of rl) {
    const input = raw.trim();
    if (!input) {
      rl.prompt();
      continue;
    }
    if (input === "/exit" || input === "/quit") break;
    if (input === "/help") {
      console.log("/help  show commands\n/clear clear conversation\n/exit  quit");
      rl.prompt();
      continue;
    }
    if (input === "/clear") {
      history.length = 0;
      console.log("Conversation cleared.");
      rl.prompt();
      continue;
    }

    try {
      client ??= createModelClient(config);
      const answer = await sendChat(client, config, history, input);
      history.push({ role: "user", content: input });
      history.push({ role: "assistant", content: answer });
      console.log(`\n${answer}\n`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`\n[RIOT ERROR] ${message}\n`);
    }
    rl.prompt();
  }
  rl.close();
  console.log("\nRIOT session closed.");
}
