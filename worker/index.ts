interface CounterRow {
  total: number;
}

interface CounterStatement {
  first<Row>(): Promise<Row | null>;
}

interface CounterDatabase {
  prepare(query: string): CounterStatement;
}

interface Env {
  DB: CounterDatabase;
}

const PACKS_PATH = "/api/packs";
const READ_TOTAL = "SELECT total FROM pack_counter WHERE id = 1";
const ADD_OPENED_PACK =
  "UPDATE pack_counter SET total = total + 1 WHERE id = 1 RETURNING total";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}

function sentFromThisSite(request: Request) {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

async function totalResponse(env: Env, query: string) {
  const row = await env.DB.prepare(query).first<CounterRow>();
  return row
    ? jsonResponse({ total: row.total })
    : jsonResponse({ error: "Counter row is missing" }, 500);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== PACKS_PATH) {
      return jsonResponse({ error: "Not found" }, 404);
    }

    try {
      if (request.method === "GET") {
        return await totalResponse(env, READ_TOTAL);
      }
      if (request.method === "POST") {
        if (!sentFromThisSite(request)) {
          return jsonResponse({ error: "Forbidden" }, 403);
        }
        return await totalResponse(env, ADD_OPENED_PACK);
      }
      return new Response(null, {
        status: 405,
        headers: { allow: "GET, POST" },
      });
    } catch {
      return jsonResponse({ error: "Counter unavailable" }, 503);
    }
  },
};
