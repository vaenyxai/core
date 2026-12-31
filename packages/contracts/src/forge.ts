import { Type as T, type Static, type TProperties } from "@sinclair/typebox";

const object = <P extends TProperties>(fields: P) =>
  T.Object(fields, { additionalProperties: false });
const str = (maxLength: number) => T.String({ maxLength });
const id = T.String({ pattern: "^[0-9a-f]{32}$" });
const tid = T.Union([id, T.Literal("")]);
const text = T.String({ minLength: 1, maxLength: 20000, pattern: "\\S" });
const token = id;
const bool = T.Boolean();
export const ForgeRequestSchema = T.Union([
  object({ op: T.Literal("list") }),
  object({ op: T.Literal("page"), pid: id, tid: id, before: T.Optional(tid) }),
  object({
    op: T.Literal("start"),
    pid: id,
    tid,
    text,
    mode: T.Union([T.Literal("ask"), T.Literal("code")]),
    requestId: T.String({
      pattern:
        "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    }),
  }),
  object({ op: T.Literal("stop"), job: id }),
  object({ op: T.Literal("steer"), job: id, text }),
  object({ op: T.Literal("approve"), token, pid: id, tid, allow: bool }),
]);
const job = object({
  id,
  pid: id,
  tid,
  busy: bool,
  step: str(4096),
  failed: bool,
  seconds: T.Number({ minimum: 0 }),
  plan: T.Optional(
    T.Array(
      object({
        title: str(4096),
        state: T.Union(
          ["active", "done", "failed", "waiting", "skipped"].map((x) =>
            T.Literal(x),
          ),
        ),
      }),
      { maxItems: 512 },
    ),
  ),
  question: T.Optional(str(50000)),
});
const approval = object({
  token: tid,
  pid: id,
  tid,
  kind: T.Union([
    T.Literal("command"),
    T.Literal("projectFiles"),
    T.Literal("loginSource"),
  ]),
  title: str(4096),
  files: T.Array(str(4096), { maxItems: 4096 }),
  detail: str(500000),
  desktopOnly: bool,
});
export const ForgeListSchema = object({
  version: str(80),
  busy: bool,
  projects: T.Array(
    object({
      id,
      name: str(1024),
      threads: T.Array(object({ id, title: str(4096), archived: bool })),
    }),
  ),
  job: T.Union([job, T.Null()]),
  approval: T.Union([approval, T.Null()]),
});
export const ForgePageSchema = object({
  items: T.Array(
    object({
      id,
      request: str(500000),
      answer: str(2000000),
      failed: bool,
      completedAt: T.Number({ minimum: 0 }),
      elapsed: T.Number({ minimum: 0 }),
      verified: bool,
      changes: T.Array(object({ file: str(4096), diff: str(2000000) })),
    }),
  ),
  older: bool,
});
export const ForgeStartedSchema = object({ job: id });
export const ForgeOkSchema = object({ ok: T.Literal(true) });
export type ForgeRequest = Static<typeof ForgeRequestSchema>;
export type ForgeList = Static<typeof ForgeListSchema>;
export type ForgePage = Static<typeof ForgePageSchema>;
export type ForgeJob = NonNullable<ForgeList["job"]>;
export type ForgeApproval = NonNullable<ForgeList["approval"]>;
export type ForgeItem = ForgePage["items"][number];
