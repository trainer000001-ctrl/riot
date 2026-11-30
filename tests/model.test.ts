import { describe, expect, test } from "bun:test";
import { createModelClient } from "../src/model.ts";
import type { RiotConfig } from "../src/config.ts";

const baseConfig: RiotConfig = {
  baseURL: "https://api.openai.com/v1",
  apiKey: "",
  model: "test-model",
  host: "127.0.0.1",
  port: 8787,
  serverApiKey: "",
};

describe("model provider configuration", () => {
  test("requires a key for the official OpenAI endpoint", () => {
    expect(() => createModelClient(baseConfig)).toThrow(/OPENAI_API_KEY is required/);
  });

  test("allows compatible local endpoints without a key", () => {
    const client = createModelClient({
      ...baseConfig,
      baseURL: "http://127.0.0.1:11434/v1",
    });
    expect(client).toBeDefined();
  });

  test("accepts a configured key for the official OpenAI endpoint", () => {
    const client = createModelClient({
      ...baseConfig,
      apiKey: "test-key",
    });
    expect(client).toBeDefined();
  });
});
