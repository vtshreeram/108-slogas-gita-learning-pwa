import { describe, expect, it, vi } from "vitest";
import { clientErrorResponse } from "@/lib/server/client-errors";
import { clientKey, createRateLimiter } from "@/lib/server/rate-limit";
import { GET as health } from "@/app/api/health/route";

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("https://gita.test/api/client-errors", { method: "POST", body, headers: { "Content-Type": "application/json", ...headers } });
const valid = { source: "window-error", name: "TypeError", message: "x is undefined", path: "/" };

describe("/api/client-errors", () => {
  it("logs a valid report as one searchable JSON line", async () => {
    const log = vi.fn();
    const response = await clientErrorResponse(post(JSON.stringify(valid)), log);
    expect(response.status).toBe(204);
    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.parse(log.mock.calls[0][0]);
    expect(line).toMatchObject({ type: "client_error", ...valid });
    expect(typeof line.at).toBe("string");
  });

  it("drops malformed, invalid and oversized reports without logging", async () => {
    const log = vi.fn();
    expect((await clientErrorResponse(post("not json"), log)).status).toBe(400);
    expect((await clientErrorResponse(post(JSON.stringify({ ...valid, source: "nope" })), log)).status).toBe(400);
    expect((await clientErrorResponse(post(JSON.stringify({ ...valid, extra: 1 })), log)).status).toBe(400);
    expect((await clientErrorResponse(post(JSON.stringify({ ...valid, stack: "s".repeat(9000) })), log)).status).toBe(413);
    expect((await clientErrorResponse(post("{}", { "Content-Length": "999999" }), log)).status).toBe(413);
    expect(log).not.toHaveBeenCalled();
  });
});

describe("/api/client-errors abuse limits", () => {
  it("accepts the app's own pages and refuses other websites", async () => {
    const log = vi.fn();
    const body = JSON.stringify(valid);
    expect((await clientErrorResponse(post(body, { Origin: "https://gita.test", "Sec-Fetch-Site": "same-origin" }), log)).status).toBe(204);
    expect((await clientErrorResponse(post(body, { Origin: "https://evil.test" }), log)).status).toBe(403);
    expect((await clientErrorResponse(post(body, { "Sec-Fetch-Site": "cross-site" }), log)).status).toBe(403);
    expect((await clientErrorResponse(post(body, { Origin: "https://gita.test", "Sec-Fetch-Site": "same-site" }), log)).status).toBe(403);
    expect((await clientErrorResponse(post(body, { Origin: "null" }), log)).status).toBe(403);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("compares the origin with the public host behind a proxy", async () => {
    const log = vi.fn();
    const request = new Request("http://internal:3000/api/client-errors", { method: "POST", body: JSON.stringify(valid), headers: { "Content-Type": "application/json", Origin: "https://gita.example", "X-Forwarded-Host": "gita.example" } });
    expect((await clientErrorResponse(request, log)).status).toBe(204);
  });

  it("refuses bodies that are not JSON by type, and counts bytes rather than characters", async () => {
    const log = vi.fn();
    expect((await clientErrorResponse(post(JSON.stringify(valid), { "Content-Type": "text/plain" }), log)).status).toBe(415);
    // 3000 three-byte characters: under the 8 KB limit as characters, over it as bytes.
    expect((await clientErrorResponse(post(JSON.stringify({ ...valid, stack: "அ".repeat(3000) })), log)).status).toBe(413);
    expect(log).not.toHaveBeenCalled();
  });
});

describe("/api/client-errors rate limit", () => {
  const from = (ip: string) => post(JSON.stringify(valid), { "X-Forwarded-For": `${ip}, 10.0.0.1` });

  it("answers 429 once one address sends too many, without logging, and lets others through", async () => {
    const log = vi.fn();
    const limit = createRateLimiter({ perKey: 2, total: 100, windowMs: 60_000 });
    expect((await clientErrorResponse(from("1.1.1.1"), log, limit)).status).toBe(204);
    expect((await clientErrorResponse(from("1.1.1.1"), log, limit)).status).toBe(204);
    const limited = await clientErrorResponse(from("1.1.1.1"), log, limit);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect((await clientErrorResponse(from("2.2.2.2"), log, limit)).status).toBe(204);
    expect(log).toHaveBeenCalledTimes(3);
  });

  it("caps all addresses together, and opens again after the window", () => {
    let t = 0;
    const limit = createRateLimiter({ perKey: 5, total: 3, windowMs: 1000, now: () => t });
    expect(["a", "b", "c", "d"].map((k) => limit.take(k))).toEqual([true, true, true, false]);
    t = 1000;
    expect(limit.take("d")).toBe(true);
  });

  it("remembers a bounded number of addresses", () => {
    let t = 0;
    const limit = createRateLimiter({ perKey: 1, total: 1000, windowMs: 1000, maxKeys: 2, now: () => t });
    expect([limit.take("a"), limit.take("b"), limit.take("c")]).toEqual([true, true, true]); // "a" was forgotten
    expect(limit.take("a")).toBe(true);
    t = 500;
    expect(limit.take("a")).toBe(false);
  });

  it("keys clients by the proxy's first forwarded address", () => {
    expect(clientKey(from("9.9.9.9"))).toBe("9.9.9.9");
    expect(clientKey(post("{}", { "X-Real-IP": "8.8.8.8" }))).toBe("8.8.8.8");
    expect(clientKey(post("{}"))).toBe("unknown");
  });
});

describe("/api/health", () => {
  it("answers ok and is never cached", async () => {
    const response = health();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect((await response.json()).status).toBe("ok");
  });
});
