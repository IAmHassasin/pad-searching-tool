import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildAbsoluteShareUrl,
  buildAssistResonanceSearchUrl,
  buildSearchParamsFromFilters,
  parseMonsterFiltersFromSearch,
  parseSkillFiltersFromSearch,
} from "./monster-search-url.ts";
import { EMPTY_MONSTER_FILTERS, EMPTY_SKILL_FILTERS } from "../types.ts";

function filtersFromUrl(url: string) {
  const search = url.slice(url.indexOf("?"));
  return parseMonsterFiltersFromSearch(search, EMPTY_MONSTER_FILTERS);
}

describe("assist resonance search", () => {
  it("keeps Fire (attribute id 0) on the attribute filter", () => {
    const url = buildAssistResonanceSearchUrl({
      attribute_1_id: 0,
      type_1_id: 2,
      type_2_id: 4,
      type_3_id: null,
    });
    assert.ok(url);
    const filters = filtersFromUrl(url);
    assert.equal(filters.attributeSlots[0].has(0), true);
    assert.equal(filters.attributeMatch, "all");
    assert.equal(filters.awakeningIds.includes(49), true);
    assert.equal(filters.types.has(2), true);
    assert.equal(filters.types.has(4), true);
  });

  it("keeps a non-zero primary attribute", () => {
    const url = buildAssistResonanceSearchUrl({
      attribute_1_id: 1,
      type_1_id: 5,
      type_2_id: null,
      type_3_id: null,
    });
    assert.ok(url);
    assert.equal(filtersFromUrl(url).attributeSlots[0].has(1), true);
  });

  it("keeps type id 0 and still drops awakening id 0", () => {
    const filters = parseMonsterFiltersFromSearch(
      "?types=0,5&awakeningIds=0,49&attributeSlot2=0",
      EMPTY_MONSTER_FILTERS
    );
    assert.equal(filters.types.has(0), true);
    assert.equal(filters.types.has(5), true);
    assert.deepEqual(filters.awakeningIds, [49]);
    assert.equal(filters.attributeSlots[1].has(0), true);
  });
});

describe("stats range removal", () => {
  it("ignores legacy hpMin/atkMax/rcvMin params on old share links", () => {
    const filters = parseMonsterFiltersFromSearch(
      "?hpMin=1000&atkMax=2500&rcvMin=10&rarity=7",
      EMPTY_MONSTER_FILTERS
    );
    assert.equal(filters.rarity.has(7), true);
    assert.equal("hpMin" in filters, false);
    assert.equal("atkMax" in filters, false);
    assert.equal("rcvMin" in filters, false);
  });

  it("never emits stats params on share links", () => {
    const q = buildSearchParamsFromFilters(
      { ...EMPTY_MONSTER_FILTERS, idQuery: " 10432 " },
      EMPTY_SKILL_FILTERS
    );
    for (const key of ["hpMin", "hpMax", "atkMin", "atkMax", "rcvMin", "rcvMax"]) {
      assert.equal(q.has(key), false, key);
    }
    assert.equal(q.get("idQuery"), "10432");
  });

  it("round-trips the id / name query", () => {
    const q = buildSearchParamsFromFilters(
      { ...EMPTY_MONSTER_FILTERS, idQuery: "Flame" },
      EMPTY_SKILL_FILTERS
    );
    const filters = parseMonsterFiltersFromSearch(`?${q}`, EMPTY_MONSTER_FILTERS);
    assert.equal(filters.idQuery, "Flame");
  });
});

describe("active CD share params", () => {
  const cdParams = (activeCdMin: number | null, activeCdMax: number | null) =>
    buildSearchParamsFromFilters(EMPTY_MONSTER_FILTERS, {
      ...EMPTY_SKILL_FILTERS,
      activeCdMin,
      activeCdMax,
    });

  it("shares the applied range and reads it back", () => {
    const q = cdParams(null, 8);
    assert.equal(q.get("activeCdMin"), "1");
    assert.equal(q.get("activeCdMax"), "8");
    const skill = parseSkillFiltersFromSearch(`?${q}`, EMPTY_SKILL_FILTERS);
    assert.equal(skill.activeCdMin, 1);
    assert.equal(skill.activeCdMax, 8);
  });

  it("leaves out a CD filter the search ignores", () => {
    for (const [min, max] of [[6, null], [15, 8]] as const) {
      const q = cdParams(min, max);
      assert.equal(q.has("activeCdMin"), false, `${min}-${max}`);
      assert.equal(q.has("activeCdMax"), false, `${min}-${max}`);
    }
  });
});

describe("legacy active CD share links", () => {
  it("keeps the exact-CD meaning of a link with one CD bound", () => {
    const maxOnly = parseSkillFiltersFromSearch("?activeCdMax=8", EMPTY_SKILL_FILTERS);
    assert.equal(maxOnly.activeCdMin, 8);
    assert.equal(maxOnly.activeCdMax, 8);
    const minOnly = parseSkillFiltersFromSearch("?activeCdMin=6", EMPTY_SKILL_FILTERS);
    assert.equal(minOnly.activeCdMin, 6);
    assert.equal(minOnly.activeCdMax, 6);
  });
});

describe("share link origin", () => {
  const SITE = "https://pad.example.com";
  const API = "https://api.example.com";
  // The Android app serves its bundle from this origin; only that device can open it.
  const APP_ORIGIN = "https://localhost";

  it("links to the page origin in a browser", () => {
    assert.equal(
      buildAbsoluteShareUrl("/?activeTags=100", { pageOrigin: SITE, nativeApp: false }),
      "https://pad.example.com/?activeTags=100"
    );
    // A web build that calls a separate API host still links to the site it runs on.
    assert.equal(
      buildAbsoluteShareUrl("/", { pageOrigin: SITE, nativeApp: false, apiBase: API }),
      "https://pad.example.com/"
    );
    assert.equal(
      buildAbsoluteShareUrl("/?q=1", {
        pageOrigin: "http://localhost:5173",
        nativeApp: false,
      }),
      "http://localhost:5173/?q=1"
    );
  });

  it("links to the deployed site from the Android app, never to localhost", () => {
    assert.equal(
      buildAbsoluteShareUrl("/?activeTags=100", {
        pageOrigin: APP_ORIGIN,
        nativeApp: true,
        apiBase: `${API}/`,
      }),
      "https://api.example.com/?activeTags=100"
    );
    // API mounted under a path: the site is still at the origin root.
    assert.equal(
      buildAbsoluteShareUrl("/?q=1", {
        pageOrigin: APP_ORIGIN,
        nativeApp: true,
        apiBase: `${API}/v1`,
      }),
      "https://api.example.com/?q=1"
    );
  });

  it("prefers an explicit share origin in the Android app only", () => {
    assert.equal(
      buildAbsoluteShareUrl("/?q=1", {
        pageOrigin: APP_ORIGIN,
        nativeApp: true,
        apiBase: API,
        shareOrigin: ` ${SITE}/ `,
      }),
      "https://pad.example.com/?q=1"
    );
    // A browser build keeps linking to the page it runs on (dev, staging).
    assert.equal(
      buildAbsoluteShareUrl("/?q=1", {
        pageOrigin: "http://localhost:5173",
        nativeApp: false,
        apiBase: API,
        shareOrigin: SITE,
      }),
      "http://localhost:5173/?q=1"
    );
  });

  it("never lets the link path replace the origin", () => {
    for (const path of ["//evil.example/x", "https://evil.example/x"]) {
      assert.equal(
        buildAbsoluteShareUrl(path, {
          pageOrigin: APP_ORIGIN,
          nativeApp: true,
          apiBase: API,
        }),
        "https://api.example.com/",
        path
      );
    }
  });

  it("ignores a share origin or API base that is not an http(s) URL", () => {
    assert.equal(
      buildAbsoluteShareUrl("/?q=1", {
        pageOrigin: APP_ORIGIN,
        nativeApp: true,
        apiBase: API,
        shareOrigin: "not a url",
      }),
      "https://api.example.com/?q=1"
    );
    assert.equal(
      buildAbsoluteShareUrl("/?q=1", {
        pageOrigin: APP_ORIGIN,
        nativeApp: true,
        apiBase: "/api",
        shareOrigin: "javascript:alert(1)",
      }),
      "https://localhost/?q=1"
    );
  });
});
