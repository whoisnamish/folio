/** The one question asked when someone starts, and what follows from it. */
export const FOCUSES = ["track", "budget", "save", "cards", "invest"] as const;
export type Focus = (typeof FOCUSES)[number];
export const GOAL_KINDS = ["trip", "laptop", "cushion"] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];
export const GOAL_NAME: Record<GoalKind, string> = { trip: "A trip", laptop: "A laptop", cushion: "Emergency fund" };
/** How they mostly pay, so what's left to connect can be named. */
export const PAYS = ["apple", "text", "cash"] as const;
export type Pay = (typeof PAYS)[number];
export const MAX_PLACES = 8;
