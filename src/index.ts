#!/usr/bin/env bun
import { runCLI } from "./cli.ts";

try {
  await runCLI(Bun.argv.slice(2));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`RIOT failed: ${message}`);
  process.exitCode = 1;
}
