// Voeg hier alle bekende flag-ID's toe (formaat: YY.MM.DD.feat|fix|AB|event.naam)
export const FLAGS = {
  HOI: "26.12.20.feat.hoi", // Test flag, toont hoi op startscherm
  MCP: "26.12.20.feat.MCP"
} as const;

export type FlagId = (typeof FLAGS)[keyof typeof FLAGS];
export const FLAG_IDS = Object.values(FLAGS) as [FlagId, ...FlagId[]];

// Fallback-waarden voor selfhosters als een flag nog niet in de database staat
export const FLAG_DEFAULTS: Record<FlagId, boolean> = {
  [FLAGS.HOI]: false,
  [FLAGS.MCP]: false
};


