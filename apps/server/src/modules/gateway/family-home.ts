import {
  familyDefaults,
  HomeChangeSchema,
  type FamilyHome,
  type HomeChange,
} from "@vaenyx/contracts";
import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../../config.js";
import type { DatabaseHandle } from "../../db/database.js";
import { listRoutineSummaries } from "../core/routines.js";
import { findMode } from "../core/modes.js";
import { authenticateOwner } from "../guard/auth.js";
import { removedIds } from "./routine-shelf.js";

type Context = { config: AppConfig; database: DatabaseHandle };
type State = Pick<FamilyHome, "pins" | "icon" | "hints" | "lists">;
function readState(db: DatabaseHandle, modeId: string | null) {
  const row = db.sqlite
    .prepare("SELECT revision,state FROM family_home WHERE mode_id IS ?")
    .get(modeId) as { revision: number; state: string } | undefined;
  const data: State = row
    ? JSON.parse(row.state)
    : {
        pins: familyDefaults,
        lists: [],
        icon: "sun",
        hints: true,
      };
  return { ...data, revision: row?.revision ?? 0, modeId };
}

// A shortcut never grants capabilities. The existing mode and model checks
// still apply. Custom modes only get tools selected for them.
export function familyTools(context: Context, modeId: string | null) {
  const hidden = new Set(removedIds(context.database));
  const pins = modeId ? readState(context.database, modeId).pins : null;
  return listRoutineSummaries(context.config.routinesDirectory).filter(
    (r) => !hidden.has(r.id) && (!pins || pins.includes(r.id)),
  );
}

export function registerFamilyHomeRoutes(
  app: FastifyInstance,
  context: Context,
) {
  const db = context.database;
  const path = "/v1/family-home";
  function view(modeId: string | null, viewer: string | null): FamilyHome {
    const state = readState(db, modeId);
    const available = [
      "@lists",
      ...familyTools(context, viewer).map((r) => r.id),
    ];
    return {
      ...state,
      available,
      pins: state.pins.filter((id) => available.includes(id)),
      // Arranging a relative's home never returns their list contents.
      lists: viewer === modeId ? state.lists : [],
    };
  }
  app.get<{ Querystring: { modeId?: string } }>(
    path,
    async (request, reply) => {
      const owner = authenticateOwner(db, request);
      if (!owner)
        return reply.code(401).send({ error: "Owner login required." });
      const target = request.query.modeId ?? owner.modeId;
      if (
        (owner.modeId && target !== owner.modeId) ||
        (target !== null &&
          (typeof target !== "string" || !target || !findMode(db, target)))
      )
        return reply.code(404).send({ error: "Home not found." });
      return reply
        .header("Cache-Control", "no-store")
        .send(view(target, owner.modeId));
    },
  );
  app.post<{ Body: HomeChange }>(
    path,
    { schema: { body: HomeChangeSchema } },
    async (request, reply) => {
      const owner = authenticateOwner(db, request);
      if (!owner)
        return reply.code(401).send({ error: "Owner login required." });
      const change = request.body;
      const { modeId, revision } = change;
      if (
        (change.action === "layout" && owner.modeId) ||
        (change.action === "lists" && modeId !== owner.modeId)
      )
        return reply
          .code(403)
          .send({ error: "This change is unavailable in this mode." });
      if (modeId && !findMode(db, modeId))
        return reply.code(404).send({ error: "Home not found." });
      const state = readState(db, modeId);
      if (change.action === "layout") {
        const allowed = view(modeId, null).available;
        if (change.pins.some((id) => !allowed.includes(id)))
          return reply.code(400).send({ error: "Unknown tool." });
        Object.assign(state, {
          pins: change.pins,
          icon: change.icon,
          hints: change.hints,
        });
      } else {
        if (owner.modeId && !state.pins.includes("@lists"))
          return reply
            .code(403)
            .send({ error: "Lists are unavailable in this mode." });
        if (
          new Set(change.lists.map((l) => l.name.trim().toLowerCase())).size !==
          change.lists.length
        )
          return reply.code(400).send({ error: "List names must be unique." });
        state.lists = change.lists;
      }
      const { pins, icon, hints, lists } = state;
      const data = JSON.stringify({ pins, icon, hints, lists });
      // Compare-and-swap prevents a stale phone overwriting a newer list.
      const result =
        revision === 0
          ? db.sqlite
              .prepare(
                "INSERT OR IGNORE INTO family_home(mode_id,state) VALUES (?,?)",
              )
              .run(modeId, data)
          : db.sqlite
              .prepare(
                "UPDATE family_home SET revision=revision+1,state=? WHERE mode_id IS ? AND revision=?",
              )
              .run(data, modeId, revision);
      if (!result.changes)
        return reply
          .code(409)
          .send({ error: "Home changed. Refresh and try again." });
      return view(modeId, owner.modeId);
    },
  );
}
