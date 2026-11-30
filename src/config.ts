export interface RiotConfig {
  baseURL: string;
  apiKey: string;
  model: string;
  host: string;
  port: number;
  serverApiKey: string;
}

function readPort(value: string | undefined): number {
  if (!value) return 8787;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`RIOT_PORT must be an integer between 1 and 65535; received "${value}".`);
  }
  return port;
}

export function loadConfig(env: Record<string, string | undefined> = Bun.env): RiotConfig {
  return {
    baseURL: (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    apiKey: env.OPENAI_API_KEY || "",
    model: env.RIOT_MODEL || "gpt-4.1-mini",
    host: env.RIOT_HOST || "127.0.0.1",
    port: readPort(env.RIOT_PORT),
    serverApiKey: env.RIOT_API_KEY || "",
  };
}
