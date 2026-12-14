import type { PatternEntry, SkillType } from "./pattern-types.ts";

/**
 * Regex-catalog chip SQL (tags searched with regexp() on the skill text).
 * Free of Nest decorators so node tests build the same clauses the search runs.
 */

/** Key a chip is selected by: its dadguide tag id, else its English tag name. */
export function patternTagKey(tag: {
  tag_id: number | null;
  tag_name_en: string;
}): string {
  return tag.tag_id != null ? String(tag.tag_id) : tag.tag_name_en;
}

/** Catalog regexes of one tag. */
export function tagRegexPatterns(
  catalog: readonly PatternEntry[],
  skillType: SkillType,
  tagKey: string
): string[] {
  return catalog
    .filter((p) => p.skill_type === skillType && patternTagKey(p) === tagKey)
    .map((p) => p.regex_pattern);
}

/** Catalog regexes that widen an official tag chip (`text_fallback` entries). */
export function tagFallbackPatterns(
  catalog: readonly PatternEntry[],
  skillType: SkillType,
  tagKey: string
): string[] {
  return catalog
    .filter(
      (p) =>
        p.text_fallback === true &&
        p.tag_id != null &&
        p.skill_type === skillType &&
        patternTagKey(p) === tagKey
    )
    .map((p) => p.regex_pattern);
}

/** OR-group of regexp() calls for one tag on its skill description column. */
export function tagOrClauseSql(
  patterns: readonly string[],
  columnExpr: string,
  params: unknown[]
): string | null {
  if (!patterns.length) return null;
  const parts = patterns.map((pat) => {
    params.push(pat);
    return `regexp(?, ${columnExpr}) = 1`;
  });
  return `(${parts.join(" OR ")})`;
}
