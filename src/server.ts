import type OpenAI from "openai";
import type { RiotConfig } from "./config.ts";
import { createModelClient } from "./model.ts";

type ChatRequest = {
  model?: string;
  messages?: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
};

export async function startServer(config: RiotConfig): Promise<void> {
  const client = createModelClient(config);
  const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    async fetch(request) {
      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/health") {
        return Response.json({ status: "ok", name: "riot", model: config.model });
      }

      if (request.method === "GET" && url.pathname === "/v1/models") {
        try {
          const page = await client.models.list();
          return Response.json({
            object: "list",
            data: page.data.map((model) => ({
              id: model.id,
              object: "model",
              created: 0,
              owned_by: "provider",
            })),
          });
        } catch (error) {
          return errorResponse(error);
        }
      }

      if (request.method === "POST" && url.pathname === "/v1/chat/completions") {
        try {
          const body = (await request.json()) as ChatRequest;
          if (!Array.isArray(body.messages) || body.messages.length === 0) {
            return Response.json(
              { error: { message: "messages must be a non-empty array", type: "invalid_request_error" } },
              { status: 400 },
            );
          }

          if (body.stream === true) {
            const upstream = await client.chat.completions.create({
              model: body.model || config.model,
              messages: body.messages,
              ...(body.temperature === undefined ? {} : { temperature: body.temperature }),
              ...(body.max_tokens === undefined ? {} : { max_tokens: body.max_tokens }),
              stream: true,
            });

            const encoder = new TextEncoder();
            const stream = new ReadableStream<Uint8Array>({
              async start(controller) {
                try {
                  for await (const chunk of upstream) {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
                  }
                  controller.enqueue(encoder.encode("data: [DONE]\n\n"));
                  controller.close();
                } catch (error) {
                  controller.error(error);
                }
              },
            });
            return new Response(stream, {
              headers: {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache",
                Connection: "keep-alive",
              },
            });
          }

          const completion = await client.chat.completions.create({
            model: body.model || config.model,
            messages: body.messages,
            ...(body.temperature === undefined ? {} : { temperature: body.temperature }),
            ...(body.max_tokens === undefined ? {} : { max_tokens: body.max_tokens }),
            stream: false,
          });
          return Response.json(completion);
        } catch (error) {
          return errorResponse(error);
        }
      }

      return Response.json(
        { error: { message: "Not found", type: "not_found_error" } },
        { status: 404 },
      );
    },
  });

  console.log(`RIOT API listening at http://${server.hostname}:${server.port}`);
  console.log("Endpoints: GET /health, GET /v1/models, POST /v1/chat/completions");
}

function errorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error);
  return Response.json(
    { error: { message, type: "upstream_error" } },
    { status: 502 },
  );
}
