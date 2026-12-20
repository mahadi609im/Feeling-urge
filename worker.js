/* Feeling urge: Cloudflare Worker.
   - POST /api/data  -> saves / loads one account's data in KV (key = email)
   - everything else -> your normal site files (static assets) */
const MAX_BYTES = 2000000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const H = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const out = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/data") {
      if (request.method !== "POST") return out({ error: "method" }, 405);
      if (!env.DATA) return out({ error: "KV binding DATA is missing" }, 500);
      const text = await request.text();
      if (text.length > MAX_BYTES) return out({ error: "too large" }, 413);
      let b;
      try { b = JSON.parse(text); } catch (e) { return out({ error: "bad json" }, 400); }
      const email = String((b && b.email) || "").trim().toLowerCase();
      if (!EMAIL.test(email) || email.length > 200) return out({ error: "bad email" }, 400);
      const key = "u:" + email;

      if (b.op === "get") {
        const v = await env.DATA.get(key);
        if (v === null) return out({ error: "none" }, 404);
        return new Response(v, { headers: H });
      }
      if (b.op === "put") {
        if (typeof b.ts !== "number" || !isFinite(b.ts) || !b.payload || typeof b.payload !== "object") return out({ error: "bad body" }, 400);
        const curText = await env.DATA.get(key);
        if (curText !== null) {
          let cur = null;
          try { cur = JSON.parse(curText); } catch (e) {}
          if (cur && typeof cur.ts === "number" && cur.ts > b.ts) return out({ error: "stale", ts: cur.ts }, 409);
          /* one safety copy per day, kept 30 days */
          const day = new Date().toISOString().slice(0, 10);
          const bk = "b:" + day + ":" + email;
          if ((await env.DATA.get(bk)) === null) await env.DATA.put(bk, curText, { expirationTtl: 2592000 });
        }
        await env.DATA.put(key, JSON.stringify({ ts: b.ts, payload: b.payload }));
        return out({ ok: true, ts: b.ts });
      }
      return out({ error: "op" }, 400);
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  }
};
