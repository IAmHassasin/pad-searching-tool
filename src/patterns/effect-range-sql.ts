import type {
  EffectLoopColumns,
  EffectValueFamily,
  EffectValueRangeInput,
} from "./effect-value-types.ts";
import type { SkillType } from "./pattern-types.ts";
import { loopCopyCount } from "./skill-charge-sql.ts";

/**
 * Effect value / turn range SQL (`effect_match()` / `effect_loop()`).
 * Free of Nest decorators so node tests build the same clauses the search runs.
 */

/** A range the caller cannot run as given (bad family id, bad loop input). */
export class EffectRangeInputError extends Error {
  readonly name = "EffectRangeInputError";
}

function finite(n: number | null | undefined): n is number {
  return n != null && Number.isFinite(n);
}

/**
 * One family's range clause: OR across its matchers (any matcher hitting a
 * value — and duration — inside the range qualifies the monster). Null when
 * the range sets no bound this family supports.
 */
export function effectRangeClauseSql(
  family: EffectValueFamily,
  range: EffectValueRangeInput,
  columnExprFor: (skillType: SkillType) => string,
  params: unknown[],
  loopColumns?: EffectLoopColumns | null
): string | null {
  const valueOn = family.supports_value !== false;
  const turnsOn = family.supports_turns === true;
  const min = valueOn && finite(range.min) ? range.min : null;
  const max = valueOn && finite(range.max) ? range.max : null;
  const turnMin = turnsOn && finite(range.turnMin) ? range.turnMin : null;
  const turnMax = turnsOn && finite(range.turnMax) ? range.turnMax : null;
  const wantLoop =
    range.loop === true && turnsOn && range.skillType !== "leader_skill";
  const copies = wantLoop ? loopCopyCount(range.loopCopies) : null;
  if (wantLoop && copies == null) {
    throw new EffectRangeInputError("Loop copies must be 1, 2, or 3.");
  }
  if (
    min == null &&
    max == null &&
    turnMin == null &&
    turnMax == null &&
    !wantLoop
  ) {
    return null;
  }
  if (wantLoop && !loopColumns) {
    throw new EffectRangeInputError(
      "Loop effect filter requires active skill cooldown."
    );
  }

  const matchers = (family.matchers ?? []).filter(
    (m) => !range.skillType || m.skill_type === range.skillType
  );
  const used = wantLoop
    ? matchers.filter((m) => m.skill_type === "active_skill")
    : matchers;
  if (!used.length) return null;

  const permanent = family.no_duration_is_permanent === true ? 1 : 0;
  const parts = used.map((matcher) => {
    params.push(
      matcher.regex,
      valueOn ? (matcher.value_group ?? 1) : 0,
      min,
      max,
      turnMin,
      turnMax
    );
    const column = columnExprFor(matcher.skill_type);
    if (wantLoop && loopColumns && copies != null) {
      params.push(copies, permanent);
      return (
        `effect_loop(?, ?, ${column}, ?, ?, ?, ?, ` +
        `${loopColumns.cooldownExpr}, ${loopColumns.chargesPerTurnExpr}, ` +
        `${loopColumns.stageCooldownsExpr}, ?, ?) = 1`
      );
    }
    params.push(permanent);
    return `effect_match(?, ?, ${column}, ?, ?, ?, ?, ?) = 1`;
  });

  return `(${parts.join(" OR ")})`;
}

/**
 * Range clause for `range.familyId`. A range with no skill-type scope also
 * matches the family's `legacy_unscoped_family_ids`.
 */
export function effectRangeClauseForFamilies(
  familyOf: (familyId: string) => EffectValueFamily | undefined,
  range: EffectValueRangeInput,
  columnExprFor: (skillType: SkillType) => string,
  params: unknown[],
  loopColumns?: EffectLoopColumns | null
): string | null {
  const family = familyOf(range.familyId);
  if (!family) {
    throw new EffectRangeInputError(
      `Unknown effect value family: ${range.familyId}`
    );
  }
  const families = [family];
  if (!range.skillType) {
    for (const id of family.legacy_unscoped_family_ids ?? []) {
      const extra = familyOf(id);
      if (extra) families.push(extra);
    }
  }
  const clauses: string[] = [];
  for (const f of families) {
    const clause = effectRangeClauseSql(
      f,
      range,
      columnExprFor,
      params,
      loopColumns
    );
    if (clause) clauses.push(clause);
  }
  if (!clauses.length) return null;
  return clauses.length === 1 ? clauses[0] : `(${clauses.join(" OR ")})`;
}
