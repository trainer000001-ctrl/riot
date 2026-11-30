import OpenAI from "openai";
import type { RiotConfig } from "./config.ts";

function requiresOpenAIKey(baseURL: string): boolean {
  try {
    return new URL(baseURL).hostname === "api.openai.com";
  } catch {
    return true;
  }
}

export function createModelClient(config: RiotConfig): OpenAI {
  if (!config.apiKey && requiresOpenAIKey(config.baseURL)) {
    throw new Error("OPENAI_API_KEY is required for the official OpenAI API. Compatible local endpoints may run without a key.");
  }

  return new OpenAI({
    // The SDK requires a non-empty value. OpenAI-compatible local servers commonly ignore this placeholder.
    apiKey: config.apiKey || "riot-local-no-auth",
    baseURL: config.baseURL,
    timeout: 60_000,
    maxRetries: 2,
  });
}

export async function listModels(config: RiotConfig): Promise<string[]> {
  const client = createModelClient(config);
  const page = await client.models.list();
  return page.data.map((model) => model.id).sort();
}
