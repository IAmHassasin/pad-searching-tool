/**
 * Active skill CD filter rules, mirrored from cooldownSql in
 * src/patterns/skill-search-sql.ts: both bounds → inclusive range (exact CD
 * when min = max); max alone → 1..max; min alone has no upper bound and is
 * ignored; min above max is an unfinished edit and filters nothing (the API
 * rejects that pair). Kept DOM-free so it is unit-testable under node.
 */

/** Lowest active skill CD; a max-only filter searches from here. */
export const MIN_ACTIVE_COOLDOWN = 1;

export type CooldownBounds = { min: number | null; max: number | null };

/** Range the search applies, or null when the inputs filter nothing. */
export function effectiveCooldownRange(
  min: number | null,
  max: number | null
): { min: number; max: number } | null {
  if (max == null) return null;
  const low = min ?? MIN_ACTIVE_COOLDOWN;
  if (low > max) return null;
  return { min: low, max };
}

/**
 * Writes the applied range as activeCdMin / activeCdMax (API query and share
 * URL), or nothing, so an ignored min never reaches the server or a link.
 */
export function setCooldownParams(
  q: URLSearchParams,
  min: number | null,
  max: number | null
): void {
  const range = effectiveCooldownRange(min, max);
  if (range == null) return;
  q.set("activeCdMin", String(range.min));
  q.set("activeCdMax", String(range.max));
}

/** True when the CD inputs narrow the search (counts as an active filter). */
export function hasCooldownFilter(min: number | null, max: number | null): boolean {
  return effectiveCooldownRange(min, max) != null;
}

/**
 * Applies one input edit. Typing a max while min is empty pre-fills min with
 * MIN_ACTIVE_COOLDOWN so the inputs show the range the search uses; clearing
 * max takes that pre-filled min with it (min alone would be ignored anyway).
 */
export function applyCooldownInput(
  current: CooldownBounds,
  patch: Partial<CooldownBounds>
): CooldownBounds {
  const next = { ...current, ...patch };
  if (patch.min === undefined) {
    if (patch.max != null && current.min == null) {
      next.min = MIN_ACTIVE_COOLDOWN;
    } else if (patch.max === null && current.min === MIN_ACTIVE_COOLDOWN) {
      next.min = null;
    }
  }
  return next;
}

/**
 * Bounds read from a share link. Links now carry both bounds or none; one
 * bound alone comes from a link made when that meant an exact CD, so it keeps
 * that meaning instead of following the max-only / min-only input rules.
 */
export function cooldownBoundsFromShareLink(
  min: number | null,
  max: number | null
): CooldownBounds {
  if (min != null && max == null) return { min, max: min };
  if (min == null && max != null) return { min: max, max };
  return { min, max };
}

/** One-line hint under the CD inputs. */
export function cooldownFilterHint(min: number | null, max: number | null): string {
  if (min != null && max != null && min > max) {
    return "Min is greater than max · not applied";
  }
  const range = effectiveCooldownRange(min, max);
  if (range == null) {
    return min != null
      ? "Min alone is ignored · enter a max CD"
      : "CD at max skill level · same min and max for an exact CD";
  }
  return range.min === range.max
    ? `Exactly ${range.max} turns at max skill level`
    : `${range.min}–${range.max} turns at max skill level`;
}
