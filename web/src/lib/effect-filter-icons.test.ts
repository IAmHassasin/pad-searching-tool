import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  EFFECT_FILTER_ICON_BY_CHIP,
  EFFECT_FILTER_ICON_ROW_BY_LABEL,
  EFFECT_FILTER_ICON_VARIANT_BY_LABEL,
  EFFECT_FILTER_PICKER_LABELS,
  EFFECT_FILTER_STANDALONE_ICON_IDS,
  effectFilterBadgeSize,
  effectFilterChipId,
  hasEffectFilterIcon,
  resolveEffectFilterIcon,
  type EffectFilterSkillType,
} from "./effect-filter-icons.ts";

type GroupTag = { tag_id: number | null; tag_name_en: string; label: string };
type Groups = Record<
  "active_skill_filters" | "leader_skill_filters",
  { tags: GroupTag[] }[]
>;

const groups = JSON.parse(
  readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../exports/patterns/patterns_group.json"
    ),
    "utf8"
  )
) as Groups;

const chips = (
  [
    ["active_skill_filters", "active_skill"],
    ["leader_skill_filters", "leader_skill"],
  ] as const
).flatMap(([groupKey, skillType]) =>
  groups[groupKey].flatMap((cat) =>
    cat.tags.map((tag) => ({
      skillType: skillType as EffectFilterSkillType,
      tagKey: tag.tag_id != null ? String(tag.tag_id) : tag.tag_name_en,
      label: tag.label,
    }))
  )
);

const iconExists = (iconId: string) =>
  Object.hasOwn(EFFECT_FILTER_ICON_ROW_BY_LABEL, iconId) ||
  (EFFECT_FILTER_STANDALONE_ICON_IDS as readonly string[]).includes(iconId);

describe("effect filter icons", () => {
  it("keys every icon to a chip of the catalog", () => {
    const chipIds = new Set(chips.map(effectFilterChipId));
    for (const [chipId, icon] of Object.entries(EFFECT_FILTER_ICON_BY_CHIP)) {
      assert.ok(chipIds.has(chipId), `no chip ${chipId}`);
      assert.ok(iconExists(icon.iconId), `${chipId} → ${icon.iconId}`);
    }
  });

  it("finds an icon by chip key for every chip that has one by label", () => {
    let withIcon = 0;
    for (const chip of chips) {
      const byLabel = resolveEffectFilterIcon(chip.label);
      if (!byLabel) {
        assert.equal(resolveEffectFilterIcon(chip.label, chip), null, chip.label);
        continue;
      }
      withIcon += 1;
      assert.deepEqual(
        EFFECT_FILTER_ICON_BY_CHIP[effectFilterChipId(chip)],
        byLabel,
        `${chip.label} is not keyed by ${effectFilterChipId(chip)}`
      );
    }
    assert.ok(withIcon >= 27);
  });

  it("keeps a chip's icon when the server rewords its label", () => {
    for (const chip of chips) {
      if (!hasEffectFilterIcon(chip.label, chip)) continue;
      assert.deepEqual(
        resolveEffectFilterIcon("Some New Wording", chip),
        resolveEffectFilterIcon(chip.label, chip),
        chip.label
      );
    }
    // An older server still calls the ally chip "Attribute Change".
    const ally = { skillType: "active_skill", tagKey: "100" } as const;
    assert.deepEqual(resolveEffectFilterIcon("Attribute Change", ally), {
      iconId: "Attribute Change",
      badge: { text: "A", tone: "ally" },
    });
  });

  it("shows the ally and enemy attribute chips with the same icon and their own badge", () => {
    const ally = resolveEffectFilterIcon("Ally Att. Change", {
      skillType: "active_skill",
      tagKey: "100",
    });
    const enemy = resolveEffectFilterIcon("Enemy Att. Change", {
      skillType: "active_skill",
      tagKey: "enemy_attribute_change",
    });
    assert.ok(ally && enemy);
    assert.equal(ally.iconId, enemy.iconId);
    assert.deepEqual(ally.badge, { text: "A", tone: "ally" });
    assert.deepEqual(enemy.badge, { text: "E", tone: "enemy" });
    // Label alone (tier boards store the label) gives the same icons.
    assert.deepEqual(resolveEffectFilterIcon("Ally Att. Change"), ally);
    assert.deepEqual(resolveEffectFilterIcon("Enemy Att. Change"), enemy);
  });

  it("maps every variant to an existing base icon", () => {
    // Tier boards store variant labels, so a variant outlives a reworded chip.
    for (const [label, variant] of Object.entries(
      EFFECT_FILTER_ICON_VARIANT_BY_LABEL
    )) {
      assert.ok(iconExists(variant.baseLabel), `${label} → ${variant.baseLabel}`);
    }
  });

  it("resolves a standalone icon and rejects unknown labels", () => {
    const [standalone] = EFFECT_FILTER_STANDALONE_ICON_IDS;
    assert.deepEqual(resolveEffectFilterIcon(standalone), {
      iconId: standalone,
      badge: null,
    });
    assert.equal(resolveEffectFilterIcon("No Such Effect"), null);
    assert.equal(resolveEffectFilterIcon("constructor"), null);
    assert.equal(hasEffectFilterIcon("No Such Effect"), false);
  });

  it("offers every icon once in the tier maker picker, variants included", () => {
    assert.equal(
      new Set(EFFECT_FILTER_PICKER_LABELS).size,
      EFFECT_FILTER_PICKER_LABELS.length
    );
    for (const label of EFFECT_FILTER_PICKER_LABELS) {
      assert.ok(resolveEffectFilterIcon(label), label);
    }
    // Stored boards keep the plain icon; new picks can tell ally from enemy.
    for (const label of ["Attribute Change", "Ally Att. Change", "Enemy Att. Change"]) {
      assert.ok(EFFECT_FILTER_PICKER_LABELS.includes(label), label);
    }
    for (const id of EFFECT_FILTER_STANDALONE_ICON_IDS) {
      assert.ok(EFFECT_FILTER_PICKER_LABELS.includes(id), id);
    }
  });

  it("keeps the badge letter readable on small icons", () => {
    for (const iconSize of [18, 20, 22]) {
      const { side, fontSize } = effectFilterBadgeSize(iconSize);
      assert.ok(side >= 10, `side at ${iconSize}`);
      assert.ok(fontSize >= 8, `font at ${iconSize}`);
      assert.ok(side < iconSize);
    }
    assert.deepEqual(effectFilterBadgeSize(30), { side: 14, fontSize: 11 });
  });
});
