import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, symlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addProjectMemory,
  clearProjectMemory,
  listProjectMemory,
  removeProjectMemory,
  searchProjectMemory,
} from "../src/memory.ts";

let workspace = "";

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), "riot-memory-test-"));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe("project memory", () => {
  test("creates a private, inspectable project-scoped store", async () => {
    const entry = await addProjectMemory(workspace, "The API uses Bun.serve.", ["architecture"]);
    const stored = JSON.parse(await readFile(join(workspace, ".riot", "memory.json"), "utf8"));
    expect(stored.version).toBe(1);
    expect(stored.entries[0].id).toBe(entry.id);
    expect((await listProjectMemory(workspace))).toHaveLength(1);
  });

  test("searches content and tags without returning unrelated notes", async () => {
    await addProjectMemory(workspace, "The API uses Bun.serve.", ["runtime"]);
    await addProjectMemory(workspace, "Use a small typed config module.", ["architecture"]);
    expect(await searchProjectMemory(workspace, "runtime")).toHaveLength(1);
    expect(await searchProjectMemory(workspace, "typed")).toHaveLength(1);
  });

  test("rejects credential-like content and duplicate memories", async () => {
    await expect(addProjectMemory(workspace, "OPENAI_API_KEY=example-secret")).rejects.toThrow(/credential/i);
    await addProjectMemory(workspace, "Keep the CLI first.");
    await expect(addProjectMemory(workspace, "Keep the CLI first.")).rejects.toThrow(/already exists/i);
  });

  test("removes and clears entries explicitly", async () => {
    const first = await addProjectMemory(workspace, "First note.");
    await addProjectMemory(workspace, "Second note.");
    expect(await removeProjectMemory(workspace, first.id)).toBe(true);
    expect(await clearProjectMemory(workspace)).toBe(1);
    expect(await listProjectMemory(workspace)).toHaveLength(0);
  });

  test("refuses a symbolic-link memory directory", async () => {
    const outside = await mkdtemp(join(tmpdir(), "riot-memory-outside-"));
    try {
      await symlink(outside, join(workspace, ".riot"));
      await expect(addProjectMemory(workspace, "Do not follow links.")).rejects.toThrow(/symbolic link/i);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test("rejects a malformed store instead of silently overwriting it", async () => {
    await mkdir(join(workspace, ".riot"));
    await Bun.write(join(workspace, ".riot", "memory.json"), "{broken");
    await expect(addProjectMemory(workspace, "A note.")).rejects.toThrow(/invalid JSON/i);
  });
});
