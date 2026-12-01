import { describe, expect, test } from "bun:test";
import { AdaptiveRunGuard } from "../src/adaptive.ts";

describe("adaptive run guard", () => {
  test("requires validation after an approved write", () => {
    const guard = new AdaptiveRunGuard();
    guard.observe({ name: "propose_file_change", result: "Approved and written: src/a.ts (10 characters)." });
    expect(guard.verificationRequired).toBe(true);
    expect(guard.decideFinalization()).toBe("repair");
    guard.observe({ name: "run_project_check", result: "COMMAND: bun test\nEXIT CODE: 0" });
    expect(guard.verificationRequired).toBe(false);
    expect(guard.decideFinalization()).toBe("complete");
  });

  test("does not accept a check that ran before the latest write", () => {
    const guard = new AdaptiveRunGuard();
    guard.observe({ name: "run_project_check", result: "COMMAND: bun test\nEXIT CODE: 0" });
    guard.observe({ name: "propose_file_change", result: "Approved and written: src/a.ts (10 characters)." });
    expect(guard.verificationRequired).toBe(true);
  });

  test("does not treat git status as code validation", () => {
    const guard = new AdaptiveRunGuard();
    guard.observe({ name: "propose_file_change", result: "Approved and written: src/a.ts (10 characters)." });
    guard.observe({ name: "run_project_check", result: "COMMAND: git status --short\nEXIT CODE: 0" });
    expect(guard.verificationRequired).toBe(true);
  });

  test("allows bounded repair attempts after failed checks", () => {
    const guard = new AdaptiveRunGuard(2);
    guard.observe({ name: "propose_file_change", result: "Approved and written: src/a.ts (10 characters)." });
    guard.observe({ name: "run_project_check", result: "COMMAND: bun test\nEXIT CODE: 1\nSTDERR:\nfailed" });
    expect(guard.failedValidationCount).toBe(1);
    expect(guard.decideFinalization()).toBe("repair");
    guard.observe({ name: "run_project_check", result: "COMMAND: bun run check\nEXIT CODE: 2" });
    expect(guard.failedValidationCount).toBe(2);
    expect(guard.decideFinalization()).toBe("repair");
    guard.observe({ name: "run_project_check", result: "COMMAND: bun test\nEXIT CODE: 1" });
    expect(guard.repairBudgetExhausted).toBe(true);
    expect(guard.decideFinalization()).toBe("blocked");
  });

  test("does not require tests for a read-only task", () => {
    const guard = new AdaptiveRunGuard();
    guard.observe({ name: "read_file", result: "FILE: README.md" });
    expect(guard.decideFinalization()).toBe("complete");
  });

  test("validates retry budget configuration", () => {
    expect(() => new AdaptiveRunGuard(-1)).toThrow();
    expect(() => new AdaptiveRunGuard(6)).toThrow();
  });
});
