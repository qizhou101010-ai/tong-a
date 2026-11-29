import "server-only";
import { getIdentity, type VerifiedIdentity } from "../../cursor/identity";
import { CaseError } from "@/lib/errors";
import type { Actor, Lane } from "@/lib/types";

const hits = new Map<string, number[]>();

export function limitWrites(sub: string) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(sub) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= 60) {
    hits.set(sub, recent);
    throw new CaseError(429, "这一分钟写得太密，稍等再送");
  }
  recent.push(now);
  hits.set(sub, recent);
}

export function actorFrom(identity: VerifiedIdentity): Actor {
  if (identity.kind === "key") {
    return { kind: "key", label: identity.name.trim() || "未命名钥匙" };
  }
  return {
    kind: "person",
    label: identity.name.trim() || identity.email.trim() || "未署名",
  };
}

export function laneOf(identity: VerifiedIdentity): Lane {
  return identity.stage === "preview" ? "preview" : "production";
}

export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}

function assertWrite(request: Request, requireJson: boolean) {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") throw new CaseError(403, "拒绝跨站提交");
  const origin = request.headers.get("origin");
  if (origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new CaseError(403, "拒绝跨站提交");
    }
    const allowed = [request.headers.get("x-forwarded-host"), request.headers.get("host")]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.split(",")[0]?.trim() ?? "");
    if (!allowed.includes(originHost)) throw new CaseError(403, "拒绝跨站提交");
  }
  if (!requireJson) return;
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) throw new CaseError(415, "请用 JSON 提交");
}

export async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > 200_000) throw new CaseError(413, "内容太长");
  const text = await request.text();
  if (text.length > 200_000) throw new CaseError(413, "内容太长");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new CaseError(400, "JSON 无法解析");
  }
}

export async function handle(
  request: Request,
  fn: (identity: VerifiedIdentity) => Promise<Response>,
  options?: { write?: boolean },
) {
  try {
    const identity = await getIdentity(request);
    if (!identity.verified) {
      return json({ error: "需要从 Cursor 登录后再打开这份案卷" }, 401);
    }
    if (options?.write) {
      assertWrite(request, request.method !== "DELETE");
      limitWrites(identity.sub);
    }
    return await fn(identity);
  } catch (error) {
    if (error instanceof CaseError) return json({ error: error.message }, error.status);
    console.error("case request failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "案卷暂时打不开" }, 500);
  }
}
