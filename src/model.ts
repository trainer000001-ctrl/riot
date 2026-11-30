import OpenAI from "openai";
import type { RiotConfig } from "./config.ts";

export function createModelClient(config: RiotConfig): OpenAI {
  if (!config.apiKey) {
    throw new Error("OPENAI_API_KEY is not configured. Add it to .env or your environment.");
  }

  return new OpenAI({
    apiKey: config.apiKey,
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
