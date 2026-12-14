export type SkillType = "active_skill" | "leader_skill";

export type PatternEntry = {
  example_matched_text: string;
  regex_pattern: string;
  skill_type: SkillType;
  status: string;
  tag_id: number | null;
  tag_name_en: string;
  /**
   * Official tag chips only. The regex is OR'ed with the dadguide tag match,
   * for skill text dadguide leaves untagged (delayed activation, newer target
   * lists). Other regexes of an official tag are not used by search.
   */
  text_fallback?: boolean;
};

export type PatternsCatalogFile = {
  patterns: PatternEntry[];
};

export type PatternFilterTag = {
  tag_id: number | null;
  tag_name_en: string;
  label: string;
  patternCount?: number;
};

export type PatternFilterCategory = {
  category_id: string;
  category_name: string;
  tags: PatternFilterTag[];
};

export type PatternsGroupFile = {
  active_skill_filters: PatternFilterCategory[];
  leader_skill_filters: PatternFilterCategory[];
};

export type PatternTagSelection = {
  skillType: SkillType;
  tagKey: string;
};
