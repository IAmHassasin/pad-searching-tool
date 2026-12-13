import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listFilterableAwakeningIds } from "./awakening-filter-groups.ts";
import { listVanishFilterableAwakeningIds } from "./vanish-filter-groups.ts";

/** Row enhance ×3, base resist bind/blind/jammer/poison, base orb enhance. */
const RETIRED_IDS = [116, 117, 118, 119, 120, 10, 11, 12, 13, 14, 15, 16, 17, 18, 29];
/** The "+" versions that replace them in the picker. */
const PLUS_IDS = [52, 68, 69, 70, 99, 100, 101, 102, 103, 104];

describe("awakening filter groups", () => {
  it("no longer offers the retired base / ×3 awakenings", () => {
    const ids = listFilterableAwakeningIds();
    for (const id of RETIRED_IDS) assert.ok(!ids.includes(id), `#${id} still listed`);
  });

  it("keeps the + versions", () => {
    const ids = listFilterableAwakeningIds();
    for (const id of PLUS_IDS) assert.ok(ids.includes(id), `#${id} missing`);
  });

  it("keeps base orb enhance that vanish assists still grant in the vanish picker", () => {
    const vanish = listVanishFilterableAwakeningIds();
    assert.ok(vanish.includes(16));
    assert.ok(vanish.includes(29));
  });
});
