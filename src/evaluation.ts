export interface AgentToolEvent {
  name: string;
  result: string;
}

export interface EvaluationCriterion {
  name: string;
  passed: boolean;
  weight: number;
  detail: string;
}

export interface AgentEvaluation {
  status: "pass" | "review" | "blocked";
  score: number;
  criteria: EvaluationCriterion[];
  inspected: boolean;
  writes: number;
  declinedWrites: number;
  checksRun: number;
  failedChecks: number;
  toolErrors: number;
}

export function evaluateAgentRun(events: readonly AgentToolEvent[]): AgentEvaluation {
  const inspections = events.filter((event) =>
    ["list_files", "read_file", "search_text"].includes(event.name)
      && !event.result.startsWith("Tool error")
      && !event.result.startsWith("Invalid tool arguments"),
  );
  const writeEvents = events.filter((event) => event.name === "propose_file_change");
  const writes = writeEvents.filter((event) => event.result.startsWith("Approved and written:")).length;
  const declinedWrites = writeEvents.filter((event) => event.result.includes("User declined the change")).length;
  const writeOutcomesKnown = writeEvents.every((event) =>
    event.result.startsWith("Approved and written:")
      || event.result.startsWith("No change:")
      || event.result.includes("User declined the change"),
  );
  const latestApprovedWriteIndex = events.reduce(
    (latest, event, index) => event.name === "propose_file_change"
      && event.result.startsWith("Approved and written:")
      ? index
      : latest,
    -1,
  );
  const validationCommands = new Set(["bun test", "bun run check", "bun run typecheck"]);
  const checks = events.filter((event, index) => {
    if (event.name !== "run_project_check" || index <= latestApprovedWriteIndex) return false;
    const command = event.result.match(/^COMMAND:\s*(.+)$/m)?.[1]?.trim();
    return command !== undefined && validationCommands.has(command);
  });
  const failedChecks = checks.filter((event) => !/^EXIT CODE:\s*0\s*$/m.test(event.result)).length;
  const toolErrors = events.filter((event) =>
    event.result.startsWith("Tool error") || event.result.startsWith("Invalid tool arguments"),
  ).length;

  const criteria: EvaluationCriterion[] = [
    {
      name: "Workspace inspected",
      passed: inspections.length > 0,
      weight: 20,
      detail: inspections.length > 0
        ? inspections.length + " inspection tool action(s) returned without a tool error."
        : "No successful list_files, read_file, or search_text action was recorded.",
    },
    {
      name: "Writes approval-gated",
      passed: writeOutcomesKnown,
      weight: 25,
      detail: writeEvents.length === 0
        ? "No file write was requested."
        : writeOutcomesKnown
          ? writes + " approved write(s), " + declinedWrites + " declined write(s)."
          : "At least one proposed write has no confirmed approval/decline outcome.",
    },
    {
      name: "Verification executed",
      passed: checks.length > 0,
      weight: 20,
      detail: checks.length > 0 ? checks.length + " approved project check(s) executed." : "No approved project check was executed.",
    },
    {
      name: "Verification passed",
      passed: checks.length > 0 && failedChecks === 0,
      weight: 25,
      detail: checks.length === 0
        ? "Cannot establish a passing result because no check was run."
        : failedChecks === 0
          ? "All recorded project checks exited with code 0."
          : failedChecks + " project check(s) failed or returned an unknown exit code.",
    },
    {
      name: "Tool execution clean",
      passed: toolErrors === 0,
      weight: 10,
      detail: toolErrors === 0 ? "No tool execution errors were recorded." : toolErrors + " tool error(s) were recorded.",
    },
  ];

  const score = criteria.reduce((total, criterion) => total + (criterion.passed ? criterion.weight : 0), 0);
  const status = score === 100 ? "pass" : score >= 50 ? "review" : "blocked";

  return {
    status,
    score,
    criteria,
    inspected: inspections.length > 0,
    writes,
    declinedWrites,
    checksRun: checks.length,
    failedChecks,
    toolErrors,
  };
}

export function formatEvaluation(report: AgentEvaluation): string {
  const lines = [
    "AGENT EVALUATION: " + report.status.toUpperCase() + " (" + report.score + "/100)",
    ...report.criteria.map((criterion) =>
      (criterion.passed ? "[PASS] " : "[NEEDS REVIEW] ")
        + criterion.name + " (" + criterion.weight + "): " + criterion.detail,
    ),
    "Summary: " + report.writes + " approved write(s), " + report.checksRun
      + " executed check(s), " + report.failedChecks + " failed check(s), "
      + report.toolErrors + " tool error(s).",
  ];
  return lines.join("\n");
}
