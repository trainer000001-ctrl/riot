import type OpenAI from "openai";
import type { RiotConfig } from "./config.ts";

export async function sendChat(
  client: OpenAI,
  config: RiotConfig,
  history: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
  input: string,
): Promise<string> {
  const response = await client.chat.completions.create({
    model: config.model,
    messages: [
      {
        role: "system",
        content:
          "You are RIOT, a precise and practical engineering assistant. Be candid about uncertainty. Never claim to have changed files, run commands, or completed actions unless a tool actually did so.",
      },
      ...history,
      { role: "user", content: input },
    ],
    stream: false,
  });

  return response.choices[0]?.message?.content || "(No text response.)";
}
