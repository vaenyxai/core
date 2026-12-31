import { localForgePost } from "./forge-post.js";
import { Ajv } from "ajv";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  ForgeRequestSchema,
  ForgeListSchema,
  ForgePageSchema,
  ForgeStartedSchema,
  ForgeOkSchema,
  type ForgeRequest,
  type ForgeList,
} from "@vaenyx/contracts";
import type { DatabaseHandle } from "../../db/database.js";
import {
  forgeSession,
  isLocalDirectRequest,
  isSecureRequest,
} from "../guard/auth.js";

const ajv = new Ajv({ strict: true });
const validRequest = ajv.compile<ForgeRequest>(ForgeRequestSchema);
const validList = ajv.compile<ForgeList>(ForgeListSchema);
const validPage = ajv.compile(ForgePageSchema);
const validStart = ajv.compile(ForgeStartedSchema);
const validAck = ajv.compile(ForgeOkSchema);
const errors = {
  invalid: 400,
  denied: 403,
  missing: 404,
  busy: 409,
  stale: 409,
  duplicate: 409,
  too_large: 413,
  offline: 503,
} as const;
type Reason = keyof typeof errors;
class WorkspaceError {
  constructor(readonly code: Reason) {}
}
const endpoint = "/v1/forge/workspace";
const limit = 6 * 1024 * 1024;

function context(req: FastifyRequest, db: DatabaseHandle, port: number) {
  const h = req.headers;
  const host = h.host ?? "";
  const direct =
    isLocalDirectRequest(req) &&
    (host === "localhost:" + port || host === "127.0.0.1:" + port) &&
    !Object.keys(h).some((k) =>
      /^(forwarded$|via$|x-real-ip$|cf-|x-forwarded-|tailscale-)/.test(k),
    );
  const phone =
    isSecureRequest(req) &&
    /^[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.ts\.net(?::8443|:10000)?$/.test(host);
  if (
    (!direct && !phone) ||
    req.url !== endpoint ||
    h.authorization !== undefined ||
    h.origin !== (direct ? "http://" : "https://") + host ||
    h["sec-fetch-site"] !== "same-origin" ||
    h["x-vaenyx-action"] !== "1" ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      h["content-type"] ?? "",
    )
  )
    throw new WorkspaceError("denied");
  const client = forgeSession(db, req);
  if (!client) throw new WorkspaceError("denied");
  const local =
    direct &&
    !/VaenyxWorkspace|Android|iPhone|iPad|Mobile/i.test(
      h["user-agent"] ?? "",
    ) &&
    h["sec-ch-ua-mobile"] !== "?1";
  return { client, local };
}

async function readBody(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new WorkspaceError("offline");
  try {
    if (
      !/^application\/json\b/i.test(response.headers.get("content-type") ?? "")
    )
      throw new WorkspaceError("offline");
    if (Number(response.headers.get("content-length")) > limit)
      throw new WorkspaceError("too_large");
    const chunks: Buffer[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new WorkspaceError("too_large");
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// No provider fallback, redirects, browser headers or automatic retries.
async function callEngine(
  identity: { client: string; local: boolean },
  request: ForgeRequest,
  signal: AbortSignal,
) {
  const response = await localForgePost(
    JSON.stringify({ version: 1, ...identity, request }),
    signal,
    limit,
  );
  const result = await readBody(response);
  if (response.status !== 200) {
    const code = (result as { error?: unknown } | null)?.error;
    if (
      typeof code === "string" &&
      Object.hasOwn(errors, code) &&
      errors[code as Reason] === response.status
    )
      throw new WorkspaceError(code as Reason);
    throw new WorkspaceError("offline");
  }
  const valid =
    request.op === "list"
      ? validList
      : request.op === "page"
        ? validPage
        : request.op === "start"
          ? validStart
          : validAck;
  if (!valid(result)) throw new WorkspaceError("offline");
  return result;
}

function belongs(list: ForgeList, pid: string, tid: string) {
  const project = list.projects.find((p) => p.id === pid);
  return !!project && (!tid || project.threads.some((t) => t.id === tid));
}

function checkBinding(request: ForgeRequest, list: ForgeList, local: boolean) {
  if (request.op === "approve") {
    const a = list.approval;
    if (
      !a ||
      a.token !== request.token ||
      a.pid !== request.pid ||
      a.tid !== request.tid
    )
      throw new WorkspaceError("stale");
    if ((a.desktopOnly || a.kind === "loginSource") && !local)
      throw new WorkspaceError("denied");
    if (!list.projects.some((p) => p.id === a.pid))
      throw new WorkspaceError("denied");
  } else if (request.op === "stop" || request.op === "steer") {
    if (!list.job?.busy || list.job.id !== request.job)
      throw new WorkspaceError("stale");
    if (!list.projects.some((p) => p.id === list.job?.pid))
      throw new WorkspaceError("denied");
  } else if (request.op === "start" || request.op === "page") {
    if (!belongs(list, request.pid, request.tid))
      throw new WorkspaceError("missing");
    if (
      request.op === "start" &&
      (list.busy || list.job?.busy || list.approval)
    )
      throw new WorkspaceError("busy");
  }
}

export async function registerForgeWorkspace(
  app: FastifyInstance,
  db: DatabaseHandle,
  port: number,
) {
  const inflight = new Set<string>();
  await app.register(async (scope) => {
    scope.setErrorHandler(async (error, _, reply) => {
      const code =
        (error as { statusCode?: number }).statusCode === 413
          ? "too_large"
          : "invalid";
      return reply
        .header("cache-control", "no-store")
        .code(errors[code])
        .send({ error: code });
    });
    scope.post(
      endpoint,
      { logLevel: "silent", bodyLimit: 128 * 1024, config: { cors: false } },
      async (req, reply) => {
        reply.header("cache-control", "no-store");
        let held: string | undefined;
        try {
          const identity = context(req, db, port);
          const request = req.body;
          if (!validRequest(request)) throw new WorkspaceError("invalid");
          const signal = AbortSignal.timeout(10000);
          const verify = () => {
            if (
              signal.aborted ||
              req.raw.aborted ||
              reply.raw.destroyed ||
              context(req, db, port).client !== identity.client
            )
              throw new WorkspaceError("denied");
          };
          if (request.op !== "list") {
            if (request.op !== "page") {
              if (inflight.has(identity.client))
                throw new WorkspaceError("busy");
              held = identity.client;
              inflight.add(held);
            }
            const list = await callEngine(identity, { op: "list" }, signal);
            if (!validList(list)) throw new WorkspaceError("offline");
            checkBinding(request, list, identity.local);
            verify();
          }
          const result = await callEngine(identity, request, signal);
          verify();
          if (request.op === "list") {
            reply.header("x-vaenyx-forge-local", identity.local ? "1" : "0");
            if (
              validList(result) &&
              result.approval &&
              (result.approval.desktopOnly ||
                result.approval.kind === "loginSource") &&
              !identity.local
            ) {
              // Phones know only where confirmation belongs, never its secret or details.
              result.approval = {
                ...result.approval,
                token: "",
                desktopOnly: true,
                title: "",
                detail: "",
                files: [],
              };
            }
          }
          return reply.send(result);
        } catch (error) {
          const code = error instanceof WorkspaceError ? error.code : "offline";
          return reply.code(errors[code]).send({ error: code });
        } finally {
          if (held) inflight.delete(held);
        }
      },
    );
  });
}
