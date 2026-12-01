import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  executeCodingTool,
  resolveWorkspacePath,
  type ToolContext,
} from "../src/agent-tools.ts";

let workspace = "";
const temporaryDirectories: string[] = [];

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), "riot-agent-test-"));
  temporaryDirectories.push(workspace);
});

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

function context(approved = false): ToolContext {
  return {
    workspace,
    confirm: async () => approved,
  };
}

describe("workspace safety", () => {
  test("blocks path traversal", async () => {
    await expect(resolveWorkspacePath(workspace, "../outside.txt")).rejects.toThrow();
  });

  test("blocks secret files and internal directories", async () => {
    await expect(resolveWorkspacePath(workspace, ".env")).rejects.toThrow(/secret/i);
    await expect(resolveWorkspacePath(workspace, "keys/private.pem")).rejects.toThrow(/secret/i);
    await expect(resolveWorkspacePath(workspace, ".git/config")).rejects.toThrow(/blocked/i);
    await expect(resolveWorkspacePath(workspace, ".ssh/config")).rejects.toThrow(/blocked/i);
  });

  test("does not follow symbolic links", async () => {
    const outside = join(tmpdir(), `riot-outside-${crypto.randomUUID()}.txt`);
    await writeFile(outside, "outside");
    await symlink(outside, join(workspace, "linked.txt"));
    try {
      await expect(resolveWorkspacePath(workspace, "linked.txt")).rejects.toThrow(/symbolic links/i);
    } finally {
      await rm(outside, { force: true });
    }
  });

  test("file listing excludes local credential directories and secret files", async () => {
    await mkdir(join(workspace, ".ssh"));
    await writeFile(join(workspace, ".ssh", "config"), "Host example");
    await writeFile(join(workspace, ".env"), "PRIVATE=value");
    await writeFile(join(workspace, "visible.ts"), "export {};");
    const result = await executeCodingTool("list_files", "{}", context());
    expect(result).toContain("visible.ts");
    expect(result).not.toContain(".ssh");
    expect(result).not.toContain(".env");
  });
});

describe("approval-gated file changes", () => {
  test("does not write when user declines", async () => {
    const result = await executeCodingTool(
      "propose_file_change",
      JSON.stringify({ path: "new.ts", content: "export const value = 1;\n" }),
      context(false),
    );
    expect(result).toContain("declined");
    await expect(readFile(join(workspace, "new.ts"), "utf8")).rejects.toThrow();
  });

  test("writes only after explicit approval", async () => {
    const result = await executeCodingTool(
      "propose_file_change",
      JSON.stringify({ path: "new.ts", content: "export const value = 1;\n" }),
      context(true),
    );
    expect(result).toContain("Approved and written");
    expect(await readFile(join(workspace, "new.ts"), "utf8")).toBe("export const value = 1;\n");
  });

  test("blocks attempts to replace secret files", async () => {
    const result = await executeCodingTool(
      "propose_file_change",
      JSON.stringify({ path: ".env", content: "API_KEY=not-allowed" }),
      context(true),
    );
    expect(result).toContain("blocked");
  });

  test("does not execute a command outside the predefined check list", async () => {
    const result = await executeCodingTool(
      "run_project_check",
      JSON.stringify({ check: "arbitrary shell command" }),
      context(true),
    );
    expect(result).toContain("Unsupported check");
  });

 
describe("project memory tools", () => {
  test("requires approval before saving a note", async () => {
    const result = await executeCodingTool(
      "remember_project_fact",
      JSON.stringify({ content: "The app uses Bun.", tags: ["runtime"] }),
      context(false),
    );
    expect(result).toContain("declined");
    await expect(readFile(join(workspace, ".riot", "memory.json"), "utf8")).rejects.toThrow();
  });

  test("stores approved notes and exposes them through untrusted search results", async () => {
    const saved = await executeCodingTool(
      "remember_project_fact",
      JSON.stringify({ content: "The app uses Bun.", tags: ["runtime"] }),
      context(true),
    );
    expect(saved).toContain("Stored approved project memory");
    const found = await executeCodingTool(
      "search_project_memory",
      JSON.stringify({ query: "Bun" }),
      context(),
    );
    expect(found).toContain("untrusted notes");
    expect(found).toContain("The app uses Bun.");
  });
});
});
