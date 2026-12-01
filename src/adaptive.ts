export interface AdaptiveToolEvent {
  name: string;
  result: string;
}

export type FinalizationDecision = "complete" | "repair" | "blocked";

const VALIDATION_CHECKS = new Set(["bun test", "bun run check", "bun run typecheck"]);

function isSuccessfulValidation(result: string): boolean {
  const command = result.match(/^COMMAND:\s*(.+)$/m)?.[1]?.trim();
  if (!command || !VALIDATION_CHECKS.has(command)) return false;
  return /^EXIT CODE:\s*0\s*$/m.test(result);
}

function isFailedValidation(result: string): boolean {
  const command = result.match(/^COMMAND:\s*(.+)$/m)?.[1]?.trim();
  if (!command || !VALIDATION_CHECKS.has(command)) return false;
  return /^EXIT CODE:\s*(?!0(?:\s|$))\d+\s*$/m.test(result)
    || !/^EXIT CODE:\s*\d+\s*$/m.test(result);
}

/**
 * Runtime guard for bounded self-correction.
 * A successful validation only counts when it happened after the latest approved write.
 */
export class AdaptiveRunGuard {
  private sequence = 0;
  private latestApprovedWrite = -1;
  private latestPassingValidation = -1;
  private failedValidations = 0;
  private verificationPrompts = 0;

  constructor(private readonly maxRepairAttempts = 2) {
    if (!Number.isInteger(maxRepairAttempts) || maxRepairAttempts < 0 || maxRepairAttempts > 5) {
      throw new Error("maxRepairAttempts must be an integer between 0 and 5.");
    }
  }

  observe(event: AdaptiveToolEvent): void {
    this.sequence += 1;

    if (event.name === "propose_file_change" && event.result.startsWith("Approved and written:")) {
      this.latestApprovedWrite = this.sequence;
      return;
    }

    if (event.name !== "run_project_check") return;

    if (isSuccessfulValidation(event.result)) {
      if (this.sequence > this.latestApprovedWrite) {
        this.latestPassingValidation = this.sequence;
      }
      return;
    }

    if (isFailedValidation(event.result) && this.sequence > this.latestApprovedWrite) {
      this.failedValidations += 1;
    }
  }

  get verificationRequired(): boolean {
    return this.latestApprovedWrite >= 0
      && this.latestPassingValidation < this.latestApprovedWrite;
  }

  get repairBudgetExhausted(): boolean {
    return this.failedValidations > this.maxRepairAttempts;
  }

  get failedValidationCount(): number {
    return this.failedValidations;
  }

  decideFinalization(): FinalizationDecision {
    if (!this.verificationRequired) return "complete";
    if (this.repairBudgetExhausted || this.verificationPrompts >= this.maxRepairAttempts) {
      return "blocked";
    }
    this.verificationPrompts += 1;
    return "repair";
  }
}
