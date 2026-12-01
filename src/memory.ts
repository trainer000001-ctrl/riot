import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const MEMORY_DIRECTORY = ".riot";
const MEMORY_FILENAME = "memory.json";
const MAX_MEMORY_BYTES = 512_000;
const MAX_ENTRIES = 200;
const MAX_CONTENT_LENGTH = 2_000;
const MAX_TAG_LENGTH = 32;

export interface MemoryEntry {
  id: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

interface MemoryDocument {
  version: 1;
  entries: MemoryEntry[];
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeTags(tags: readonly string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))]
    .map((tag) => {
      if (tag.length > MAX_TAG_LENGTH || !/^[a-z0-9][a-z0-9._-]*$/.test(tag)) {
        throw new Error("Memory tags must be short labels containing letters, numbers, dots, underscores, or hyphens.");
      }
      return tag;
    })
    .slice(0, 12);
}

function validateContent(content: string): string {
  const normalized = content.trim();
  if (!normalized) throw new Error("Memory content cannot be empty.");
  if (normalized.length > MAX_CONTENT_LENGTH) {
    throw new Error("Memory content exceeds the " + MAX_CONTENT_LENGTH + " character limit.");
  }
  if (normalized.includes("\0")) throw new Error("Memory content cannot contain NUL characters.");
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(normalized)) {
    throw new Error("Private keys cannot be stored in project memory.");
  }
  if (/\b(?:api[_-]?key|password|passwd|client[_-]?secret|access[_-]?token)\s*[:=]\s*\S+/i.test(normalized)) {
    throw new Error("Credential-like values cannot be stored in project memory.");
  }
  return normalized;
}

async function memoryFilePath(workspace: string, createDirectory: boolean): Promise<string | null> {
  const root = await Bun.file(workspace).exists() ? await import("node:fs/promises").then((fs) => fs.realpath(workspace)) : null;
  if (!root) throw new Error("Workspace directory does not exist.");
  const directory = resolve(root, MEMORY_DIRECTORY);

  try {
    const metadata = await lstat(directory);
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
      throw new Error("RIOT memory directory must be a real directory, not a symbolic link.");
    }
  } catch (error) {
    if (!isMissing(error)) throw error;
    if (!createDirectory) return null;
    await mkdir(directory, { mode: 0o700 });
  }

  const file = resolve(directory, MEMORY_FILENAME);
  try {
    const metadata = await lstat(file);
    if (metadata.isSymbolicLink() || !metadata.isFile()) {
      throw new Error("RIOT memory store must be a regular file, not a symbolic link.");
    }
    if (metadata.size > MAX_MEMORY_BYTES) {
      throw new Error("RIOT memory store exceeds the " + MAX_MEMORY_BYTES + " byte safety limit.");
    }
  } catch (error) {
    if (!isMissing(error)) throw error;
    if (!createDirectory) return null;
  }
  return file;
}

function emptyDocument(): MemoryDocument {
  return { version: 1, entries: [] };
}

async function loadDocument(workspace: string): Promise<{ file: string | null; document: MemoryDocument }> {
  const file = await memoryFilePath(workspace, false);
  if (!file) return { file: null, document: emptyDocument() };

  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return { file: null, document: emptyDocument() };
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("RIOT memory store contains invalid JSON. Back it up and repair or remove .riot/memory.json.");
  }

  if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.entries)) {
    throw new Error("RIOT memory store has an unsupported format.");
  }
  if (parsed.entries.length > MAX_ENTRIES) {
    throw new Error("RIOT memory store contains more than " + MAX_ENTRIES + " entries.");
  }

  const entries: MemoryEntry[] = [];
  for (const value of parsed.entries) {
    if (!isRecord(value)
      || typeof value.id !== "string"
      || typeof value.content !== "string"
      || typeof value.createdAt !== "string"
      || typeof value.updatedAt !== "string"
      || !Array.isArray(value.tags)
      || !value.tags.every((tag) => typeof tag === "string")) {
      throw new Error("RIOT memory store contains a malformed entry.");
    }
    entries.push({
      id: value.id,
      content: validateContent(value.content),
      tags: normalizeTags(value.tags as string[]),
      createdAt: value.createdAt,
      updatedAt: value.updatedAt,
    });
  }

  return { file, document: { version: 1, entries } };
}

async function saveDocument(workspace: string, document: MemoryDocument): Promise<void> {
  const file = await memoryFilePath(workspace, true);
  if (!file) throw new Error("Unable to prepare the RIOT memory store.");
  const serialized = JSON.stringify(document, null, 2) + "\n";
  if (new TextEncoder().encode(serialized).byteLength > MAX_MEMORY_BYTES) {
    throw new Error("RIOT memory store would exceed the " + MAX_MEMORY_BYTES + " byte safety limit.");
  }

  const temporary = file + ".tmp-" + crypto.randomUUID();
  try {
    await writeFile(temporary, serialized, { encoding: "utf8", flag: "wx", mode: 0o600 });
    await rename(temporary, file);
  } catch (error) {
    const { unlink } = await import("node:fs/promises");
    try { await unlink(temporary); } catch { /* best-effort temporary-file cleanup */ }
    throw error;
  }
}

export async function listProjectMemory(workspace: string): Promise<MemoryEntry[]> {
  const { document } = await loadDocument(workspace);
  return document.entries;
}

export async function searchProjectMemory(
  workspace: string,
  query: string,
  limit = 10,
): Promise<MemoryEntry[]> {
  const needle = query.trim().toLowerCase();
  if (!needle) throw new Error("Memory search query cannot be empty.");
  const entries = await listProjectMemory(workspace);
  return entries
    .filter((entry) => (entry.content + " " + entry.tags.join(" ")).toLowerCase().includes(needle))
    .slice(-Math.max(1, Math.min(50, Math.floor(limit))))
    .reverse();
}

export async function addProjectMemory(
  workspace: string,
  content: string,
  tags: readonly string[] = [],
): Promise<MemoryEntry> {
  const normalized = validateContent(content);
  const normalizedTags = normalizeTags(tags);
  const { document } = await loadDocument(workspace);
  if (document.entries.length >= MAX_ENTRIES) {
    throw new Error("Project memory is full (" + MAX_ENTRIES + " entries). Remove old entries before adding more.");
  }
  if (document.entries.some((entry) => entry.content.toLowerCase() === normalized.toLowerCase())) {
    throw new Error("This memory already exists in the project store.");
  }

  const now = new Date().toISOString();
  const entry: MemoryEntry = {
    id: crypto.randomUUID(),
    content: normalized,
    tags: normalizedTags,
    createdAt: now,
    updatedAt: now,
  };
  await saveDocument(workspace, { ...document, entries: [...document.entries, entry] });
  return entry;
}

export async function removeProjectMemory(workspace: string, id: string): Promise<boolean> {
  const { document } = await loadDocument(workspace);
  const entries = document.entries.filter((entry) => entry.id !== id);
  if (entries.length === document.entries.length) return false;
  await saveDocument(workspace, { ...document, entries });
  return true;
}

export async function clearProjectMemory(workspace: string): Promise<number> {
  const { document } = await loadDocument(workspace);
  await saveDocument(workspace, emptyDocument());
  return document.entries.length;
}

export function formatMemoryEntry(entry: MemoryEntry): string {
  const tags = entry.tags.length ? " [" + entry.tags.join(", ") + "]" : "";
  return entry.id + tags + "\n  " + entry.content + "\n  updated " + entry.updatedAt;
}
