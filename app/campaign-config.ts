/**
 * Campaign clock settings. Keep the ISO timestamp's UTC offset aligned with
 * timeZone when changing the Incursion date.
 */
export const INCURSION_CONFIG = {
  targetTimestamp: "2027-01-10T00:00:00+05:30",
  timeZone: "Asia/Kolkata",
} as const;

export const RECRUITMENT_CONFIG = {
  unlockTimestamp: "2026-12-15T00:00:00+05:30",
} as const;
