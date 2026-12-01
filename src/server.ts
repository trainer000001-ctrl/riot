import type OpenAI from "openai";
import type { RiotConfig } from "./config.ts";
import { createModelClient } from "./model.ts";

const MAX_REQUEST_BYTES = 2_000_000;

function requiresApiKey(host: string): boolean {
  return !["127.0.0.1", "localhost", "::1"].includes(host);
}

function isAuthorized(request: Request, expectedKey: string): boolean {
  if (!expectedKey) return true;
  return request.headers.get("authorization") === "Bearer " + expectedKey;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | Response> {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_REQUEST_BYTES) {
    return Response.json(
      { error: { message: "Request body exceeds 2 MB limit", type: "invalid_request_error" } },
      { status: 413 },
    );
  }

  if (!request.body) {
    return Response.json(
      { error: { message: "Request body is required", type: "invalid_request_error" } },
      { status: 400 },
    );
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      totalBytes += result.value.byteLength;
      if (totalBytes > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return Response.json(
          { error: { message: "Request body exceeds 2 MB limit", type: "invalid_request_error" } },
          { status: 413 },
        );
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return Response.json(
      { error: { message: "Request body must be valid JSON", type: "invalid_request_error" } },
      { status: 400 },
    );
  }

  if (!isRecord(value)) {
    return Response.json(
      { error: { message: "Request body must be a JSON object", type: "invalid_request_error" } },
      { status: 400 },
    );
  }
  return value;
}

async function proxyResponsesAPI(
  request: Request,
  config: RiotConfig,
): Promise<Response> {
  const parsed = await readJsonObject(request);
  if (parsed instanceof Response) return parsed;

  const body = {
    ...parsed,
    model: typeof parsed.model === "string" && parsed.model.length > 0 ? parsed.model : config.model,
  };

  const headers = new Headers({ "Content-Type": "application/json" });
  if (config.apiKey) headers.set("Authorization", "Bearer " + config.apiKey);

  const upstream = await fetch(config.baseURL.replace(/\/+$/, "") + "/responses", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });

  const responseHeaders = new Headers();
  for (const name of ["content-type", "cache-control", "x-request-id", "retry-after"]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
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
          const parsed = await readJsonObject(request);
          if (parsed instanceof Response) return parsed;
          if (!Array.isArray(parsed.messages) || parsed.messages.length === 0) {
            return Response.json(
              { error: { message: "messages must be a non-empty array", type: "invalid_request_error" } },
              { status: 400 },
            );
          }

          const body: Record<string, unknown> = {
            ...parsed,
            model: typeof parsed.model === "string" && parsed.model.length > 0 ? parsed.model : config.model,
          };

          if (body.stream === true) {
            const upstream = await getClient().chat.completions.create({
              ...body,
              stream: true,
            } as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming);

            const encoder = new TextEncoder();
            const stream = new ReadableStream<Uint8Array>({
              async start(controller) {
                try {
                  for await (const chunk of upstream) {
                    controller.enqueue(encoder.encode("data: " + JSON.stringify(chunk) + "\n\n"));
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
            ...body,
            stream: false,
          } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming);
          return Response.json(completion);
        } catch (error) {
          return errorResponse(error);
        }
      }

      if (request.method === "POST" && url.pathname === "/v1/responses") {
        try {
          return await proxyResponsesAPI(request, config);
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

  console.log("RIOT API listening at http://" + server.hostname + ":" + server.port);
  console.log("Endpoints: GET /health, GET /v1/models, POST /v1/chat/completions, POST /v1/responses");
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
