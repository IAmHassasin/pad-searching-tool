/**
 * Which icon an effect filter chip shows. No image imports here, so node
 * tests can check the tables against the chip catalog; the images live in
 * `effect-filter-sprite.ts`.
 */

export type EffectFilterSkillType = "active_skill" | "leader_skill";

/** One chip of the filter catalog (`patterns_group.json`). */
export type EffectFilterChipRef = {
  skillType: EffectFilterSkillType;
  tagKey: string;
};

export type EffectFilterIconBadge = { text: string; tone: "ally" | "enemy" };

export type EffectFilterIcon = {
  /** Key of the sprite row or standalone image. */
  iconId: string;
  badge: EffectFilterIconBadge | null;
};

/**
 * Icon id → sprite row (top to bottom in sprite.webp). An id is the label the
 * icon was first shown under. Tier boards store these ids, so one stays even
 * when no chip carries that label any more ("Attribute Change").
 * Row 15 (inflict damage) and row 21 (bind) have no active filter icon.
 */
export const EFFECT_FILTER_ICON_ROW_BY_LABEL: Record<string, number> = {
  "RCV Burst": 0,
  "ATK Burst": 1,
  "Time Extend": 2,
  "Bind Recovery": 3,
  "Awk Bind Recovery": 4,
  "Unmatch Bind Recovery": 5,
  "Bypass Dmg Absorb": 6,
  "Bypass Att. Absorb": 7,
  "Pierce Damage Void": 8,
  "Create Spinner": 9,
  "Board Change": 10,
  "Mass Attack": 11,
  "Attribute Change": 12,
  "Damage Reduction": 13,
  "Add Combo": 14,
  "Skill Bind": 16,
  "Self ATK Burst": 17,
  "HP Multiplier Burst": 18,
  "Dmg Cap Break": 19,
  "Bypass Combo Absorb": 20,
  "Void Gravity": 22,
};

/** Icon ids drawn as standalone PNGs (not in sprite.webp). */
export const EFFECT_FILTER_STANDALONE_ICON_IDS = [
  "Skill Haste",
  "Remove Barrier",
  "Nail Orb Skyfall",
  "Orb Enhancement",
  "Leader Swap",
] as const;

export type EffectFilterStandaloneIconId =
  (typeof EFFECT_FILTER_STANDALONE_ICON_IDS)[number];

const ALLY_BADGE: EffectFilterIconBadge = { text: "A", tone: "ally" };
const ENEMY_BADGE: EffectFilterIconBadge = { text: "E", tone: "enemy" };

/**
 * Labels that reuse another icon. The game has one attribute change icon, so
 * a corner badge tells the ally and enemy chips apart.
 */
export const EFFECT_FILTER_ICON_VARIANT_BY_LABEL: Record<
  string,
  { baseLabel: string; badge: EffectFilterIconBadge }
> = {
  "Ally Att. Change": { baseLabel: "Attribute Change", badge: ALLY_BADGE },
  "Enemy Att. Change": { baseLabel: "Attribute Change", badge: ENEMY_BADGE },
};

/** Own-key check that also runs on WebViews older than `Object.hasOwn`. */
export function hasOwnKey(table: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(table, key);
}

export function effectFilterChipId(chip: EffectFilterChipRef): string {
  return `${chip.skillType}:${chip.tagKey}`;
}

const plain = (iconId: string): EffectFilterIcon => ({ iconId, badge: null });

/**
 * Chip → icon. The server sends a chip's label and may reword it; the chip
 * key does not change, so a chip found here keeps its icon. Chips without an
 * icon are hidden where only icons are shown (the mobile filter sheet).
 */
export const EFFECT_FILTER_ICON_BY_CHIP: Record<string, EffectFilterIcon> = {
  "active_skill:3": plain("ATK Burst"),
  "active_skill:enhanced_attack_self": plain("Self ATK Burst"),
  "active_skill:21": plain("RCV Burst"),
  "active_skill:enhanced_hp_burst": plain("HP Multiplier Burst"),
  "active_skill:damage_cap_increase_self": plain("Dmg Cap Break"),
  "active_skill:282": plain("Pierce Damage Void"),
  "active_skill:bypass_att_absorb": plain("Bypass Att. Absorb"),
  "active_skill:bypass_dmg_absorb": plain("Bypass Dmg Absorb"),
  "active_skill:bypass_combo_absorb": plain("Bypass Combo Absorb"),
  "active_skill:void_super_gravity": plain("Void Gravity"),
  "active_skill:remove_barrier": plain("Remove Barrier"),
  "active_skill:11": plain("Damage Reduction"),
  "active_skill:100": { iconId: "Attribute Change", badge: ALLY_BADGE },
  "active_skill:enemy_attribute_change": {
    iconId: "Attribute Change",
    badge: ENEMY_BADGE,
  },
  "active_skill:160": plain("Add Combo"),
  "active_skill:board_change": plain("Board Change"),
  "active_skill:skill_bind": plain("Skill Bind"),
  "active_skill:110": plain("Skill Haste"),
  "active_skill:80": plain("Time Extend"),
  "active_skill:22": plain("Leader Swap"),
  "active_skill:23": plain("Mass Attack"),
  "active_skill:41": plain("Bind Recovery"),
  "active_skill:215": plain("Awk Bind Recovery"),
  "active_skill:281": plain("Unmatch Bind Recovery"),
  "active_skill:2": plain("Orb Enhancement"),
  "active_skill:create_spinner": plain("Create Spinner"),
  "active_skill:nail_orb_skyfall": plain("Nail Orb Skyfall"),
};

function isIconId(iconId: string): boolean {
  return (
    hasOwnKey(EFFECT_FILTER_ICON_ROW_BY_LABEL, iconId) ||
    (EFFECT_FILTER_STANDALONE_ICON_IDS as readonly string[]).includes(iconId)
  );
}

/**
 * Icon for a chip: by chip key when the chip is known, else by label (tier
 * boards store labels, and a chip added on the server has only its label).
 */
export function resolveEffectFilterIcon(
  label: string,
  chip?: EffectFilterChipRef
): EffectFilterIcon | null {
  if (chip) {
    const chipId = effectFilterChipId(chip);
    if (hasOwnKey(EFFECT_FILTER_ICON_BY_CHIP, chipId)) {
      return EFFECT_FILTER_ICON_BY_CHIP[chipId];
    }
  }
  const variant = hasOwnKey(EFFECT_FILTER_ICON_VARIANT_BY_LABEL, label)
    ? EFFECT_FILTER_ICON_VARIANT_BY_LABEL[label]
    : null;
  const iconId = variant?.baseLabel ?? label;
  if (!isIconId(iconId)) return null;
  return { iconId, badge: variant?.badge ?? null };
}

export function hasEffectFilterIcon(
  label: string,
  chip?: EffectFilterChipRef
): boolean {
  return resolveEffectFilterIcon(label, chip) !== null;
}

/** Every icon the tier maker can place: plain icons first, then variants. */
export const EFFECT_FILTER_PICKER_LABELS: string[] = [
  ...Object.keys(EFFECT_FILTER_ICON_ROW_BY_LABEL),
  ...EFFECT_FILTER_STANDALONE_ICON_IDS,
  ...Object.keys(EFFECT_FILTER_ICON_VARIANT_BY_LABEL),
];

const BADGE_MIN_SIDE = 10;
const BADGE_MIN_FONT = 8;

/** Corner badge box and letter size; never below what stays readable. */
export function effectFilterBadgeSize(iconSize: number): {
  side: number;
  fontSize: number;
} {
  const side = Math.max(BADGE_MIN_SIDE, Math.round(iconSize * 0.46));
  return {
    side,
    fontSize: Math.max(BADGE_MIN_FONT, Math.round(side * 0.8)),
  };
}
