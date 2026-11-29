import type { Leg } from "../types";

export interface PastLegsSummary {
  visibleLegs: Leg[];
  hasOmittedMiddle: boolean;
}

/**
 * Summarize completed legs for the `Matkustettu` card:
 * shows at most 2 legs (first and most recent), with `⋮` in between if > 2.
 */
export function summarizeCompletedLegs(completedLegs: Leg[]): PastLegsSummary {
  if (completedLegs.length === 0) {
    return { visibleLegs: [], hasOmittedMiddle: false };
  }
  if (completedLegs.length <= 2) {
    return { visibleLegs: completedLegs, hasOmittedMiddle: false };
  }
  return {
    visibleLegs: [completedLegs[0], completedLegs[completedLegs.length - 1]],
    hasOmittedMiddle: true,
  };
}
