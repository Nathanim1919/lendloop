/** Choices and limits for listings. No server code, so forms can use it too. */

export const TOOL_CATEGORIES = [
  "hand_tools",
  "power_tools",
  "garden",
  "kitchen",
  "camping",
  "ladders",
  "cleaning",
  "automotive",
  "other",
] as const;

export const TOOL_CONDITIONS = ["like_new", "good", "worn"] as const;

export const NAME_MIN = 2;
export const NAME_MAX = 80;
export const DESCRIPTION_MAX = 1000;
export const MAX_LISTINGS_PER_USER = 50;
