export const dynamic = "force-dynamic";

const hopByHop = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

async function proxy(request: Request) {
  const incoming = new URL(request.url);
  const apiUrl = (await workerApiUrl()) || process.env.API_URL || "http://127.0.0.1:8787";
  const target = new URL(`${incoming.pathname}${incoming.search}`, apiUrl);
  const headers = new Headers(request.headers);
  for (const name of hopByHop) headers.delete(name);

  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    init.duplex = "half";
  }

  try {
    const bindingResponse = await forwardToBinding(incoming, init);
    if (bindingResponse) return bindingResponse;
    return await fetch(target, init);
  } catch {
    return Response.json({ error: "The project API is not running." }, { status: 502 });
  }
}

async function workerEnv() {
  try {
    const { env } = await import("cloudflare:workers");
    return env;
  } catch {
    return null;
  }
}

async function workerApiUrl() {
  const env = await workerEnv();
  return env?.API_URL;
}

async function forwardToBinding(incoming: URL, init: RequestInit) {
  const env = await workerEnv();
  if (!env?.API?.fetch) return null;
  try {
    const bindingUrl = new URL(`${incoming.pathname}${incoming.search}`, "https://geeksja-hub-api");
    return await env.API.fetch(new Request(bindingUrl, init));
  } catch {
    return null;
  }
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
