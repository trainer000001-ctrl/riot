import { describe, expect, test } from "bun:test";
import { loadConfig } from "../src/config.ts";

describe("loadConfig", () => {
  test("uses safe local defaults", () => {
    const config = loadConfig({});
    expect(config.baseURL).toBe("https://api.openai.com/v1");
    expect(config.apiKey).toBe("");
    expect(config.model).toBe("gpt-4.1-mini");
    expect(config.host).toBe("127.0.0.1");
    expect(config.port).toBe(8787);
    expect(config.serverApiKey).toBe("");
  });

  test("normalizes base URL and reads explicit values", () => {
    const config = loadConfig({
      OPENAI_BASE_URL: "https://example.test/v1///",
      OPENAI_API_KEY: "test-key",
      RIOT_MODEL: "test-model",
      RIOT_HOST: "0.0.0.0",
      RIOT_PORT: "9000",
      RIOT_API_KEY: "local-server-key",
    });
    expect(config.baseURL).toBe("https://example.test/v1");
    expect(config.apiKey).toBe("test-key");
    expect(config.model).toBe("test-model");
    expect(config.host).toBe("0.0.0.0");
    expect(config.port).toBe(9000);
    expect(config.serverApiKey).toBe("local-server-key");
  });

  test("rejects an invalid port", () => {
    expect(() => loadConfig({ RIOT_PORT: "99999" })).toThrow();
  });
});
