import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MonsterRecord } from "../types.ts";
import {
  computeModifiedStat,
  computeMonsterStatMultipliers,
  DEFAULT_AWK_MODIFIER_SETTINGS,
  isAwkEnabled,
  withAwkEnabled,
  type AwkModifierSettings,
} from "./awakening-stat-modifier.ts";

const ASSIST_RESONANCE = 138;
const SELF_RELIANCE = 139;

function monster(awakenings: string, extra: Partial<MonsterRecord> = {}): MonsterRecord {
  return {
    monster_id: 1,
    name_en: "Card",
    hp_max: 1000,
    atk_max: 500,
    rcv_max: 200,
    attribute_1_id: 0,
    type_1_id: 5,
    awakenings,
    ...extra,
  };
}

/** Both pair members switched on the way the result sort modal does it. */
function bothOn(base: AwkModifierSettings = DEFAULT_AWK_MODIFIER_SETTINGS): AwkModifierSettings {
  const opts = { allowSelfAndAssist: true };
  return withAwkEnabled(
    withAwkEnabled(base, ASSIST_RESONANCE, true, opts),
    SELF_RELIANCE,
    true,
    opts
  );
}

describe("Self-Reliance / Assist Resonance pair", () => {
  it("stays exclusive by default: turning one on drops the other", () => {
    const s = withAwkEnabled(
      withAwkEnabled(DEFAULT_AWK_MODIFIER_SETTINGS, ASSIST_RESONANCE, true),
      SELF_RELIANCE,
      true
    );
    assert.deepEqual(s.enabled, [SELF_RELIANCE]);
    assert.equal(isAwkEnabled(SELF_RELIANCE, s), true);
    assert.equal(isAwkEnabled(ASSIST_RESONANCE, s), false);
  });

  it("keeps both on when the caller allows it", () => {
    const s = bothOn();
    assert.deepEqual([...s.enabled].sort(), [ASSIST_RESONANCE, SELF_RELIANCE]);
    assert.equal(isAwkEnabled(ASSIST_RESONANCE, s), true);
    assert.equal(isAwkEnabled(SELF_RELIANCE, s), true);
  });

  it("keeps the remaining one active when the other is turned off", () => {
    const s = withAwkEnabled(bothOn(), SELF_RELIANCE, false);
    assert.deepEqual(s.enabled, [ASSIST_RESONANCE]);
    assert.equal(s.selfOrAssist, ASSIST_RESONANCE);
    assert.equal(isAwkEnabled(ASSIST_RESONANCE, s), true);
  });

  it("multiplies a card with only one of them as before", () => {
    const s = bothOn();
    assert.equal(computeModifiedStat(monster(`(${ASSIST_RESONANCE})`), s, "hp"), 3000);
    assert.equal(computeModifiedStat(monster(`(${SELF_RELIANCE})`), s, "hp"), 3000);
    assert.equal(
      computeModifiedStat(monster(`(${SELF_RELIANCE}),(${SELF_RELIANCE})`), s, "hp"),
      9000
    );
  });

  it("multiplies only once when the card has both", () => {
    const s = bothOn();
    const row = monster(`(${ASSIST_RESONANCE}),(${SELF_RELIANCE})`);
    assert.equal(computeModifiedStat(row, s, "hp"), 3000);
    assert.deepEqual(computeMonsterStatMultipliers(row, s), { hp: 3, atk: 3, rcv: 3 });
  });

  it("counts a super awakening of the pair as the same choice", () => {
    const s = bothOn();
    const row = monster(`(${ASSIST_RESONANCE})`, {
      super_awakenings: `(${SELF_RELIANCE})`,
    });
    assert.equal(computeModifiedStat(row, s, "hp"), 3000);
  });

  it("keeps the better side when one of them has more copies, whichever was picked last", () => {
    const s = bothOn();
    assert.equal(s.selfOrAssist, SELF_RELIANCE);
    const moreSelf = monster(`(${ASSIST_RESONANCE}),(${SELF_RELIANCE}),(${SELF_RELIANCE})`);
    const moreAssist = monster(`(${ASSIST_RESONANCE}),(${ASSIST_RESONANCE}),(${SELF_RELIANCE})`);
    assert.equal(computeModifiedStat(moreSelf, s, "hp"), 9000);
    assert.equal(computeModifiedStat(moreAssist, s, "hp"), 9000);
  });

  it("falls back to Self-Reliance when Multi Boost (30) blocks Assist Resonance", () => {
    const s = withAwkEnabled(bothOn(), 30, true);
    const row = monster(`(${ASSIST_RESONANCE}),(${ASSIST_RESONANCE}),(${SELF_RELIANCE}),(30)`);
    // Self-Reliance ×3 and Multi Boost ×1.5; the two Assist Resonance copies are skipped.
    assert.equal(computeModifiedStat(row, s, "hp"), 4500);
  });

  it("still applies other enabled awakenings on top", () => {
    const s = withAwkEnabled(bothOn(), 127, true);
    const row = monster(`(${ASSIST_RESONANCE}),(${SELF_RELIANCE}),(127)`);
    assert.equal(computeModifiedStat(row, s, "hp"), 4500);
  });
});
