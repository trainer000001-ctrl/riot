import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import type OpenAI from "openai";
import { loadConfig } from "./config.ts";
import { sendChat } from "./chat.ts";
import { createModelClient, listModels } from "./model.ts";
import { startServer } from "./server.ts";
import { printBanner } from "./banner.ts";
import { createTaskPlan, runCodingAgent } from "./agent.ts";
import { formatEvaluation } from "./evaluation.ts";
import { addProjectMemory, clearProjectMemory, formatMemoryEntry, listProjectMemory, removeProjectMemory, searchProjectMemory } from "./memory.ts";

const HELP = `
RIOT — terminal-native intelligence engine

Usage:
  riot                         Start interactive terminal
  riot run "task"              Plan and execute a coding task
  riot doctor                  Check runtime and configuration
  riot models                  List models from configured endpoint
  riot serve                   Start OpenAI-compatible API server
  riot memory list              List saved project notes
  riot memory search "query"    Search saved project notes
  riot memory add "fact"        Save a project note (asks for approval)
  riot memory remove <id>       Remove one project note
  riot memory clear             Clear project notes (asks for approval)
  riot --help                  Show this help

Interactive commands:
  /run <task>                  Start the plan-first coding agent
  /clear                       Clear chat history
  /help                        Show interactive commands
  /exit                        Leave RIOT

Environment:
  OPENAI_BASE_URL              OpenAI-compatible API base URL
  OPENAI_API_KEY               Provider API key
  RIOT_MODEL                   Chat model (default: gpt-4.1-mini)
  RIOT_HOST                    API host (default: 127.0.0.1)
  RIOT_PORT                    API port (default: 8787)
  RIOT_API_KEY                 Optional key required by RIOT's API server
`.trim();

type Ask = (question: string) => Promise<boolean>;

async function executeTask(
  task: string,
  config: ReturnType<typeof loadConfig>,
  ask: Ask,
): Promise<void> {
  if (!task.trim()) throw new Error('Usage: riot run "describe the coding task"');

  const client = createModelClient(config);
  const workspace = process.cwd();

  console.log(`\n[RIOT] Planning task in ${workspace}\n`);
  const plan = await createTaskPlan(client, config, task, workspace);
  console.log("========== PROPOSED PLAN ==========");
  console.log(plan);
  console.log("===================================\n");

  if (!(await ask("Approve this plan and begin?"))) {
    console.log("Plan declined. No files were changed.");
    return;
  }

  console.log("\n[RIOT] Execution started. Each write and command will require separate approval.\n");
  await runCodingAgent(client, config, task, plan, {
    workspace,
    confirm: ask,
    onMessage: (message) => console.log(`\n[RIOT] ${message}`),
    onEvaluation: (report) => console.log("\n" + formatEvaluation(report) + "\n"),
  });
}

async function runMemoryCommand(args: string[]): Promise<void> {
  const action = args[1] || "list";
  const workspace = process.cwd();

  if (action === "list") {
    const entries = await listProjectMemory(workspace);
    console.log(entries.length
      ? entries.map(formatMemoryEntry).join("\n\n")
      : "No project memory saved yet.");
    return;
  }

  if (action === "search") {
    const query = args.slice(2).join(" ").trim();
    if (!query) throw new Error('Usage: riot memory search "query"');
    const entries = await searchProjectMemory(workspace, query);
    console.log(entries.length
      ? entries.map(formatMemoryEntry).join("\n\n")
      : "No project memory matched: " + query);
    return;
  }

  if (action === "add") {
    const content = args.slice(2).join(" ").trim();
    if (!content) throw new Error('Usage: riot memory add "project fact"');
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const approved = (await rl.question("Store this project memory note? [y/N] ")).trim().toLowerCase() === "y";
      if (!approved) {
        console.log("Declined. No memory was saved.");
        return;
      }
      const entry = await addProjectMemory(workspace, content);
      console.log("Saved project memory: " + formatMemoryEntry(entry));
    } finally {
      rl.close();
    }
    return;
  }

  if (action === "remove") {
    const id = args[2];
    if (!id) throw new Error("Usage: riot memory remove <id>");
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const approved = (await rl.question("Remove memory " + id + "? [y/N] ")).trim().toLowerCase() === "y";
      if (!approved) {
        console.log("Declined. Memory was not removed.");
        return;
      }
      const removed = await removeProjectMemory(workspace, id);
      console.log(removed ? "Memory removed." : "No memory found with that ID.");
    } finally {
      rl.close();
    }
    return;
  }

  if (action === "clear") {
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const approved = (await rl.question("Clear all project memory for this workspace? [y/N] ")).trim().toLowerCase() === "y";
      if (!approved) {
        console.log("Declined. Project memory was not changed.");
        return;
      }
      const count = await clearProjectMemory(workspace);
      console.log("Cleared " + count + " project memory entr(y/ies).");
    } finally {
      rl.close();
    }
    return;
  }

  throw new Error("Unknown memory action: " + action + "\nUsage: riot memory [list|search|add|remove|clear]");
}

export async function runCLI(args: string[]): Promise<void> {
  const command = args[0];
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(HELP);
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log("RIOT 0.3.0");
    return;
  }

  if (command === "memory") {\n    await runMemoryCommand(args);\n    return;\n  }\n\n  const config = loadConfig();

  if (command === "doctor") {
    console.log("RIOT DOCTOR");
    console.log(`  Bun:          ${Bun.version}`);
    console.log(`  Model:        ${config.model}`);
    console.log(`  API URL:      ${config.baseURL}`);
    console.log(`  Provider key: ${config.apiKey ? "configured" : "not set (local endpoint mode)"}`);
    console.log(`  Server:       ${config.host}:${config.port}`);
    console.log(`  Server key:   ${config.serverApiKey ? "configured" : "not configured"}`);
    console.log(`  Workspace:    ${process.cwd()}`);
    if (!config.apiKey) {
      console.log("\n  INFO: Local OpenAI-compatible endpoints may not need a key; official OpenAI API access does.");
    }
    if (!["127.0.0.1", "localhost", "::1"].includes(config.host) && !config.serverApiKey) {
      console.log("  WARNING: Non-loopback bind requires RIOT_API_KEY. The server will refuse to start without it.");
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

  if (command === "run") {
    const task = args.slice(1).join(" ");
    const rl = createInterface({ input: stdin, output: stdout });
    const ask: Ask = async (question) =>
      (await rl.question(`${question} [y/N] `)).trim().toLowerCase() === "y";
    try {
      await executeTask(task, config, ask);
    } finally {
      rl.close();
    }
    return;
  }

  if (command && !["chat"].includes(command)) {
    console.error(`Unknown command: ${command}\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }

  await interactiveTerminal(config);
}

async function interactiveTerminal(config: ReturnType<typeof loadConfig>): Promise<void> {
  printBanner();
  console.log(`  MODEL      ${config.model}`);
  console.log(`  ENDPOINT   ${config.baseURL}`);
  console.log(`  WORKSPACE  ${process.cwd()}`);
  console.log("  MODE       CLI / CODING AGENT");
  console.log("\nType a message to chat, /run <task> to code, /help for commands, /exit to leave.\n");

  const rl = createInterface({ input: stdin, output: stdout });
  const history: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
  let client: OpenAI | undefined;

  try {
    while (true) {
      let raw: string;
      try {
        raw = await rl.question("riot > ");
      } catch {
        break;
      }

      const input = raw.trim();
      if (!input) continue;
      if (input === "/exit" || input === "/quit") break;

      if (input === "/help") {
        console.log("/run <task>  plan and execute a coding task\n/clear       clear conversation\n/exit        quit");
        continue;
      }
      if (input === "/clear") {
        history.length = 0;
        console.log("Conversation cleared.");
        continue;
      }
      if (input.startsWith("/run ")) {
        const ask: Ask = async (question) =>
          (await rl.question(`${question} [y/N] `)).trim().toLowerCase() === "y";
        try {
          await executeTask(input.slice(5).trim(), config, ask);
        } catch (error) {
          console.error(`[RIOT ERROR] ${error instanceof Error ? error.message : String(error)}`);
        }
        continue;
      }

      try {
        client ??= createModelClient(config);
        const answer = await sendChat(client, config, history, input);
        history.push({ role: "user", content: input });
        history.push({ role: "assistant", content: answer });
        console.log(`\n${answer}\n`);
      } catch (error) {
        console.error(`\n[RIOT ERROR] ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
  } finally {
    rl.close();
  }
  console.log("\nRIOT session closed.");
}
