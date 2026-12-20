import { Type, type Static } from "@sinclair/typebox";

export const familyDefaults = [
  "vaenyx-dinner-planner",
  "@lists",
  "vaenyx-family-notices",
  "vaenyx-warranty",
];
const scope = {
  modeId: Type.Union([
    Type.String({ minLength: 1, maxLength: 100 }),
    Type.Null(),
  ]),
  revision: Type.Integer({ minimum: 0 }),
};
const layout = {
  pins: Type.Array(Type.String({ minLength: 1, maxLength: 200 }), {
    uniqueItems: true,
    maxItems: 6,
  }),
  icon: Type.Union([
    Type.Literal("sun"),
    Type.Literal("leaf"),
    Type.Literal("moon"),
    Type.Literal("heart"),
  ]),
  hints: Type.Boolean(),
};
const lists = Type.Array(
  Type.Object(
    {
      name: Type.String({ maxLength: 48, pattern: "\\S" }),
      items: Type.Array(
        Type.Object(
          {
            text: Type.String({ maxLength: 160, pattern: "\\S" }),
            done: Type.Boolean(),
          },
          { additionalProperties: false },
        ),
        { maxItems: 100 },
      ),
    },
    { additionalProperties: false },
  ),
  { maxItems: 12 },
);
export const FamilyHomeSchema = Type.Object(
  {
    ...scope,
    ...layout,
    lists,
    available: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);
export const HomeChangeSchema = Type.Union([
  Type.Object(
    { ...scope, action: Type.Literal("layout"), ...layout },
    { additionalProperties: false },
  ),
  Type.Object(
    { ...scope, action: Type.Literal("lists"), lists },
    { additionalProperties: false },
  ),
]);
export type FamilyHome = Static<typeof FamilyHomeSchema>;
export type HomeChange = Static<typeof HomeChangeSchema>;
export type HomeList = FamilyHome["lists"][number];
