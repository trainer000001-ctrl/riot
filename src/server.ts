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

function requiresApiKey(host: string): boolean {
  return !["127.0.0.1", "localhost", "::1"].includes(host);
}

function isAuthorized(request: Request, expectedKey: string): boolean {
  if (!expectedKey) return true;
  const authorization = request.headers.get("authorization") || "";
  return authorization === `Bearer ${expectedKey}`;
}

export async function startServer(config: RiotConfig): Promise<void> {
  if (requiresApiKey(config.host) && !config.serverApiKey) {
    throw new Error("Refusing to bind RIOT API publicly without RIOT_API_KEY. Configure a key or bind to 127.0.0.1.");
  }

  let client: OpenAI | undefined;
  const getClient = () => (client ??= createModelClient(config));

  const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    async fetch(request) {
      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/health") {
        return Response.json({ status: "ok", name: "riot", model: config.model });
      }

      if (url.pathname.startsWith("/v1/") && !isAuthorized(request, config.serverApiKey)) {
        return Response.json(
          { error: { message: "Unauthorized", type: "authentication_error" } },
          { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
        );
      }

      if (request.method === "GET" && url.pathname === "/v1/models") {
        try {
          const page = await getClient().models.list();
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
          const contentLength = Number(request.headers.get("content-length") || 0);
          if (contentLength > 2_000_000) {
            return Response.json(
              { error: { message: "Request body exceeds 2 MB limit", type: "invalid_request_error" } },
              { status: 413 },
            );
          }

          const body = (await request.json()) as ChatRequest;
          if (!Array.isArray(body.messages) || body.messages.length === 0) {
            return Response.json(
              { error: { message: "messages must be a non-empty array", type: "invalid_request_error" } },
              { status: 400 },
            );
          }

          const options = {
            model: body.model || config.model,
            messages: body.messages,
            ...(body.temperature === undefined ? {} : { temperature: body.temperature }),
            ...(body.max_tokens === undefined ? {} : { max_tokens: body.max_tokens }),
          };

          if (body.stream === true) {
            const upstream = await getClient().chat.completions.create({
              ...options,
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
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
              },
            });
          }

          const completion = await getClient().chat.completions.create({
            ...options,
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
  if (config.serverApiKey) console.log("API authentication: Bearer key required on /v1/*");
  if (!requiresApiKey(config.host)) console.log("Network scope: local interface");
}

function errorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error);
  return Response.json(
    { error: { message, type: "upstream_error" } },
    { status: 502 },
  );
}
