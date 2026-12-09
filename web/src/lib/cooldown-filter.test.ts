import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyCooldownInput,
  cooldownBoundsFromShareLink,
  cooldownFilterHint,
  effectiveCooldownRange,
  hasCooldownFilter,
  setCooldownParams,
} from "./cooldown-filter.ts";

describe("effectiveCooldownRange", () => {
  it("keeps both bounds", () => {
    assert.deepEqual(effectiveCooldownRange(3, 8), { min: 3, max: 8 });
    assert.deepEqual(effectiveCooldownRange(5, 5), { min: 5, max: 5 });
  });

  it("starts a max-only filter at 1", () => {
    assert.deepEqual(effectiveCooldownRange(null, 8), { min: 1, max: 8 });
  });

  it("ignores min alone and an empty pair", () => {
    assert.equal(effectiveCooldownRange(8, null), null);
    assert.equal(effectiveCooldownRange(null, null), null);
    assert.equal(hasCooldownFilter(8, null), false);
    assert.equal(hasCooldownFilter(null, 8), true);
  });

  it("filters nothing while min is greater than max", () => {
    assert.equal(effectiveCooldownRange(15, 8), null);
    assert.equal(hasCooldownFilter(15, 8), false);
  });
});

describe("applyCooldownInput", () => {
  it("pre-fills min with 1 when a max is typed into an empty min", () => {
    assert.deepEqual(applyCooldownInput({ min: null, max: null }, { max: 8 }), {
      min: 1,
      max: 8,
    });
  });

  it("keeps a min the user already entered", () => {
    assert.deepEqual(applyCooldownInput({ min: 4, max: null }, { max: 8 }), {
      min: 4,
      max: 8,
    });
  });

  it("clears the pre-filled min together with max", () => {
    assert.deepEqual(applyCooldownInput({ min: 1, max: 8 }, { max: null }), {
      min: null,
      max: null,
    });
  });

  it("keeps a typed min when max is cleared, and lets min change alone", () => {
    assert.deepEqual(applyCooldownInput({ min: 4, max: 8 }, { max: null }), {
      min: 4,
      max: null,
    });
    assert.deepEqual(applyCooldownInput({ min: 1, max: 8 }, { min: null }), {
      min: null,
      max: 8,
    });
  });
});

describe("cooldownFilterHint", () => {
  it("describes what the search will apply", () => {
    assert.match(cooldownFilterHint(null, null), /same min and max/i);
    assert.match(cooldownFilterHint(6, null), /ignored/i);
    assert.match(cooldownFilterHint(5, 5), /^Exactly 5 turns/);
    assert.match(cooldownFilterHint(null, 8), /^1–8 turns/);
    assert.match(cooldownFilterHint(3, 8), /^3–8 turns/);
  });

  it("flags a min above max instead of describing a range", () => {
    assert.match(cooldownFilterHint(15, 8), /min is greater than max/i);
  });
});

describe("setCooldownParams", () => {
  const params = (min: number | null, max: number | null) => {
    const q = new URLSearchParams();
    setCooldownParams(q, min, max);
    return q.toString();
  };

  it("sends the range the search applies", () => {
    assert.equal(params(3, 8), "activeCdMin=3&activeCdMax=8");
    assert.equal(params(null, 8), "activeCdMin=1&activeCdMax=8");
    assert.equal(params(5, 5), "activeCdMin=5&activeCdMax=5");
  });

  it("sends nothing for an ignored min, min above max or no bounds", () => {
    assert.equal(params(6, null), "");
    assert.equal(params(15, 8), "");
    assert.equal(params(null, null), "");
  });
});

describe("cooldownBoundsFromShareLink", () => {
  it("reads a legacy single-bound link as that exact CD", () => {
    assert.deepEqual(cooldownBoundsFromShareLink(null, 8), { min: 8, max: 8 });
    assert.deepEqual(cooldownBoundsFromShareLink(6, null), { min: 6, max: 6 });
  });

  it("keeps a two-bound link and an empty one as they are", () => {
    assert.deepEqual(cooldownBoundsFromShareLink(3, 8), { min: 3, max: 8 });
    assert.deepEqual(cooldownBoundsFromShareLink(null, null), { min: null, max: null });
  });
});
