import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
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

  test("blocks secret files", async () => {
    await expect(resolveWorkspacePath(workspace, ".env")).rejects.toThrow(/secret/i);
    await expect(resolveWorkspacePath(workspace, "keys/private.pem")).rejects.toThrow(/secret/i);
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
});
