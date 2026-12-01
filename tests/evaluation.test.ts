import { describe, expect, test } from "bun:test";
import { evaluateAgentRun, formatEvaluation } from "../src/evaluation.ts";

describe("agent evaluation", () => {
  test("passes only when inspection, write outcomes, checks, and clean tool execution are recorded", () => {
    const report = evaluateAgentRun([
      { name: "list_files", result: "Workspace files: README.md" },
      { name: "read_file", result: "FILE: src/index.ts" },
      { name: "propose_file_change", result: "Approved and written: src/example.ts (20 characters)." },
      { name: "run_project_check", result: "COMMAND: bun test\nEXIT CODE: 0" },
    ]);
    expect(report.status).toBe("pass");
    expect(report.score).toBe(100);
    expect(report.writes).toBe(1);
    expect(formatEvaluation(report)).toContain("AGENT EVALUATION: PASS");
  });

  test("flags missing verification and failed checks for human review", () => {
    const report = evaluateAgentRun([
      { name: "list_files", result: "Workspace files: README.md" },
      { name: "run_project_check", result: "COMMAND: bun test\nEXIT CODE: 1" },
    ]);
    expect(report.status).toBe("review");
    expect(report.failedChecks).toBe(1);
    expect(report.criteria.find((criterion) => criterion.name === "Verification passed")?.passed).toBe(false);
  });

  test("does not count a passing check that predates the latest approved write", () => {
    const report = evaluateAgentRun([
      { name: "list_files", result: "Workspace files: README.md" },
      { name: "run_project_check", result: "COMMAND: bun test\\nEXIT CODE: 0" },
      { name: "propose_file_change", result: "Approved and written: src/a.ts (10 characters)." },
    ]);
    expect(report.checksRun).toBe(0);
    expect(report.criteria.find((criterion) => criterion.name === "Verification passed")?.passed).toBe(false);
  });

  test("does not count git status or diff hygiene as code validation", () => {
    const report = evaluateAgentRun([
      { name: "list_files", result: "Workspace files: README.md" },
      { name: "run_project_check", result: "COMMAND: git status --short\nEXIT CODE: 0" },
      { name: "run_project_check", result: "COMMAND: git diff --check\nEXIT CODE: 0" },
    ]);
    expect(report.checksRun).toBe(0);
    expect(report.criteria.find((criterion) => criterion.name === "Verification passed")?.passed).toBe(false);
  });

  test("blocks a run with no inspection and a tool error", () => {
    const report = evaluateAgentRun([
      { name: "read_file", result: "Tool error (read_file): missing path" },
      { name: "propose_file_change", result: "Tool error (propose_file_change): blocked" },
    ]);
    expect(report.status).toBe("blocked");
    expect(report.toolErrors).toBe(2);
  });
});
