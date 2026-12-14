import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  appendEffectTagClause,
  effectChipClauseSql,
  joinEffectClauses,
  widenEffectTagClause,
} from "../patterns/effect-filter-sql.ts";
import {
  EffectRangeInputError,
  effectRangeClauseForFamilies,
} from "../patterns/effect-range-sql.ts";
import type {
  EffectValueFamiliesFile,
  EffectValueFamily,
  EffectValueRangeInput,
} from "../patterns/effect-value-types.ts";
import {
  tagFallbackPatterns,
  tagOrClauseSql,
  tagRegexPatterns,
} from "../patterns/pattern-tag-sql.ts";
import type { PatternsCatalogFile } from "../patterns/pattern-types.ts";
import {
  effectClauseTurns,
  effectLoopMatch,
  effectMatch,
  registerSqliteRegexp,
} from "../patterns/register-sqlite-regexp.ts";
import {
  effectDurationLoops,
  loopCopyCount,
  skillChargeChargesPerTurnSql,
  stageCooldownAt,
} from "../patterns/skill-charge-sql.ts";
import {
  cooldownSql,
  parseSkillTextTerms,
  skillGlobMatch,
  skillTextTermsSql,
} from "../patterns/skill-search-sql.ts";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const dbPath = path.join(root, "seed/dadguide.sqlite");

function memoryDb(): Database.Database {
  const db = new Database(":memory:");
  registerSqliteRegexp(db);
  db.exec("CREATE TABLE s (id INTEGER, txt TEXT, cd INTEGER)");
  const insert = db.prepare("INSERT INTO s VALUES (?, ?, ?)");
  insert.run(1, "Delay enemies' next attack by 1 turn; Unlock all orbs", 5);
  insert.run(2, "Charge all allies' skills by 12 turns", 8);
  insert.run(3, "For 2 turns, reduce damage taken by 50%", 8);
  insert.run(4, "Reduce damage taken by 50%; Delay by 3 turns", 12);
  return db;
}

function ids(db: Database.Database, where: string, params: unknown[]): number[] {
  return (
    db.prepare(`SELECT id FROM s WHERE ${where} ORDER BY id`).all(...params) as {
      id: number;
    }[]
  ).map((r) => r.id);
}

describe("skill text terms", () => {
  it("splits on | and drops empty or bare-wildcard terms", () => {
    assert.deepEqual(parseSkillTextTerms(" by * turn |  | reduce damage | * "), [
      "by * turn",
      "reduce damage",
    ]);
    assert.deepEqual(parseSkillTextTerms(""), []);
  });

  it("treats wildcard terms literally and keeps * inside one clause", () => {
    assert.equal(skillGlobMatch("2x (atk) * TURN", "For 1 turn, 2x (ATK) for 3 turns"), 1);
    assert.equal(skillGlobMatch("a.c*", "abc"), 0);
    assert.equal(skillGlobMatch("taken * turns", "taken by 5%; for 2 turns"), 0);
  });

  it("stays fast on many wildcards (no backtracking)", () => {
    const text = "e".repeat(5000);
    const started = Date.now();
    assert.equal(skillGlobMatch(`${"e*".repeat(40)}zzz`, text), 0);
    assert.ok(Date.now() - started < 200);
  });

  it("ANDs every term and matches * across numbers, not across ;", () => {
    const db = memoryDb();
    const run = (raw: string) => {
      const params: unknown[] = [];
      const where = skillTextTermsSql(raw, "txt", params);
      assert.ok(where);
      return ids(db, where, params);
    };
    assert.deepEqual(run("by * turn"), [1, 2, 4]);
    assert.deepEqual(run("BY * TURN | unlock"), [1]);
    assert.deepEqual(run("reduce damage | for * turns"), [3]);
    // "taken by 50%; Delay by 3 turns" — * must not jump over the ';'.
    assert.deepEqual(run("taken * turns"), []);
    assert.deepEqual(run("50%"), [3, 4]);
  });
});

describe("active skill cooldown", () => {
  const db = memoryDb();
  // Below the lowest real CD: a max-only filter starts at 1, not at 0 / NULL.
  db.prepare("INSERT INTO s VALUES (?, ?, ?)").run(5, "", 0);
  db.prepare("INSERT INTO s VALUES (?, ?, ?)").run(6, "", null);
  const run = (min: number | null, max: number | null) => {
    const params: unknown[] = [];
    const where = cooldownSql(min, max, "cd", params);
    return where ? ids(db, where, params) : null;
  };

  it("uses an inclusive range with both bounds", () => {
    assert.deepEqual(run(5, 8), [1, 2, 3]);
    assert.deepEqual(run(6, 12), [2, 3, 4]);
  });

  it("matches the exact CD only when min equals max", () => {
    assert.deepEqual(run(8, 8), [2, 3]);
    assert.deepEqual(run(12, 12), [4]);
  });

  it("treats max alone as 1..max", () => {
    assert.deepEqual(run(null, 8), [1, 2, 3]);
    assert.deepEqual(run(null, 12), [1, 2, 3, 4]);
    assert.deepEqual(run(null, 4), []);
  });

  it("ignores min alone and an empty pair", () => {
    assert.equal(run(8, null), null);
    assert.equal(run(null, null), null);
  });
});

describe("effect clause turns", () => {
  const turnsOf = (text: string, needle: string) => {
    const at = text.indexOf(needle);
    assert.ok(at >= 0, needle);
    return effectClauseTurns(text, at, at + needle.length);
  };

  it("reads the For N turns prefix of the same clause only", () => {
    const text =
      "For 4 turns, set damage cap of Fire allies to 10,000,000,000; For 1 turn, reduce damage taken by 35%; Charge all allies' skills by 1 turn";
    assert.equal(turnsOf(text, "reduce damage taken by 35%"), 1);
    assert.equal(turnsOf(text, "set damage cap"), 4);
    assert.equal(turnsOf(text, "Charge all allies"), null);
  });

  it("splits evolving / random lists and conditions", () => {
    const text =
      "Activate a random skill from the list: 1) Delay enemies' next attack by 2 turns, 2) For 3 turns, 2x orb move time, 3) For 1 turn, reduce damage taken by 75%";
    assert.equal(turnsOf(text, "reduce damage taken by 75%"), 1);
    assert.equal(turnsOf(text, "2x orb move time"), 3);
    assert.equal(
      turnsOf("If HP >= 50%: For 9,999 turns, bypass void damage shield effects", "bypass void"),
      9999
    );
  });

  it("falls back to a trailing for N turns", () => {
    assert.equal(turnsOf("Change own Att. to Light for 5 turns", "Change own Att. to"), 5);
  });

  it("combines value and duration on the same match", () => {
    const re = "reduce damage taken[^.;]*?by (\\d+)%";
    const text =
      "For 5 turns, reduce damage taken by 35%; For 1 turn, reduce damage taken by 100%";
    assert.equal(effectMatch(re, 1, text, 100, null, 2, null), 0);
    assert.equal(effectMatch(re, 1, text, 100, null, 1, 1), 1);
    assert.equal(effectMatch(re, 1, text, 30, 40, 5, null), 1);
    // Presence-only matcher: value bounds are ignored.
    assert.equal(effectMatch("reduce damage taken", 0, text, 999, 999, 5, 5), 1);
  });
});

describe("dadguide effect families", () => {
  const families = (
    JSON.parse(
      readFileSync(
        path.join(root, "exports/patterns/effect_value_families.json"),
        "utf8"
      )
    ) as EffectValueFamiliesFile
  ).families;

  it("maps every family tag to an existing chip", () => {
    const groups = JSON.parse(
      readFileSync(path.join(root, "exports/patterns/patterns_group.json"), "utf8")
    ) as Record<string, { tags: { tag_id: number | null; tag_name_en: string }[] }[]>;
    const keys = (k: string) =>
      new Set(
        groups[k].flatMap((c) =>
          c.tags.map((t) => (t.tag_id != null ? String(t.tag_id) : t.tag_name_en))
        )
      );
    const active = keys("active_skill_filters");
    const leader = keys("leader_skill_filters");
    for (const f of families) {
      for (const t of f.tags?.active_skill ?? []) assert.ok(active.has(t), `${f.id} → ${t}`);
      for (const t of f.tags?.leader_skill ?? []) assert.ok(leader.has(t), `${f.id} → ${t}`);
      if (f.supports_value === false) {
        assert.ok(f.matchers.every((m) => m.value_group === 0), f.id);
      }
    }
  });

  it("filters shield value and turns in SQL like a direct scan", {
    skip: existsSync(dbPath) ? false : "seed/dadguide.sqlite not found",
  }, () => {
    const db = new Database(dbPath, { readonly: true });
    registerSqliteRegexp(db);
    const shield = families.find((f) => f.id === "shield_percent")!;
    const matcher = shield.matchers.find((m) => m.skill_type === "active_skill")!;
    const rows = db
      .prepare(
        "SELECT active_skill_id AS id, desc_en AS d FROM active_skills WHERE desc_en IS NOT NULL"
      )
      .all() as { id: number; d: string }[];

    const expected = new Set<number>();
    for (const row of rows) {
      const re = new RegExp(matcher.regex, "gi");
      for (const m of row.d.matchAll(re)) {
        const turns = effectClauseTurns(row.d, m.index!, m.index! + m[0].length);
        if (Number(m[1]) >= 50 && turns != null && turns >= 2 && turns <= 3) {
          expected.add(row.id);
        }
      }
    }
    const actual = new Set(
      (
        db
          .prepare(
            "SELECT active_skill_id AS id FROM active_skills WHERE effect_match(?, 1, desc_en, 50, NULL, 2, 3, 0) = 1"
          )
          .all(matcher.regex) as { id: number }[]
      ).map((r) => r.id)
    );
    db.close();
    assert.ok(expected.size > 0);
    assert.deepEqual(actual, expected);
  });
});

describe("bypass absorb chips", () => {
  const ATT = "bypass_att_absorb";
  const DMG = "bypass_dmg_absorb";
  const COMBO = "bypass_combo_absorb";
  const TAGS = [ATT, DMG, COMBO];

  const chipPatterns = (
    JSON.parse(
      readFileSync(
        path.join(root, "exports/patterns/pad_generated_patterns.json"),
        "utf8"
      )
    ) as PatternsCatalogFile
  ).patterns;
  const families = (
    JSON.parse(
      readFileSync(
        path.join(root, "exports/patterns/effect_value_families.json"),
        "utf8"
      )
    ) as EffectValueFamiliesFile
  ).families;

  // Chip search (regexp() in SQL) and the turn / loop filters read different files.
  const chipRegexes = (tag: string) =>
    tagRegexPatterns(chipPatterns, "active_skill", tag);
  const familyRegexes = (tag: string) =>
    families.find((f) => f.id === tag)?.matchers.map((m) => m.regex) ?? [];

  const tagsIn = (text: string, regexesOf: (tag: string) => string[]) =>
    TAGS.filter((tag) => regexesOf(tag).some((re) => new RegExp(re, "i").test(text)));

  // Every list shape dadguide uses for these effects (survey of the live DB).
  const LIST_CASES: [string, string[]][] = [
    ["For 2 turns, bypass att. absorb shield effects", [ATT]],
    ["For 2 turns, bypass damage absorb shield effects", [DMG]],
    ["For 1 turn, bypass combo absorb shield effects", [COMBO]],
    ["For 2 turns, bypass att. absorb and damage absorb shield effects", [ATT, DMG]],
    ["For 1 turn, bypass att. absorb and combo absorb shield effects", [ATT, COMBO]],
    ["For 2 turns, bypass damage absorb and combo absorb shield effects", [DMG, COMBO]],
    [
      "For 2 turns, bypass att. absorb, damage absorb, and combo absorb shield effects",
      [ATT, DMG, COMBO],
    ],
    ["For 3 turns, bypass void damage shield effects", []],
    // Not in today's DB: each item spelled out with its own "shield(s)".
    ["For 2 turns, bypass att. absorb shield and damage absorb shield effects", [ATT, DMG]],
    [
      "For 2 turns, bypass att. absorb shields, damage absorb shields, and combo absorb shield effects",
      [ATT, DMG, COMBO],
    ],
  ];

  it("finds every item of a bypass list (chip search)", () => {
    for (const tag of TAGS) assert.ok(chipRegexes(tag).length > 0, tag);
    for (const [text, expected] of LIST_CASES) {
      assert.deepEqual(tagsIn(text, chipRegexes), expected, text);
    }
  });

  it("finds every item of a bypass list (turn / loop filters)", () => {
    for (const tag of TAGS) assert.ok(familyRegexes(tag).length > 0, tag);
    for (const [text, expected] of LIST_CASES) {
      assert.deepEqual(tagsIn(text, familyRegexes), expected, text);
    }
  });

  // Same clauses the search builds for the chips (effectChipClauseSql for custom chips,
  // a tag without patterns skipped, joined by joinEffectClauses) on the given column.
  const allChipsWhere = (columnExpr: string, params: unknown[]) =>
    joinEffectClauses(
      TAGS.flatMap((tag) => tagOrClauseSql(chipRegexes(tag), columnExpr, params) ?? []),
      "all"
    );

  it("matches all three chips together on 12517's random skill", () => {
    const db = new Database(":memory:");
    registerSqliteRegexp(db);
    db.exec("CREATE TABLE s (id INTEGER PRIMARY KEY, txt TEXT)");
    const insert = db.prepare("INSERT INTO s (id, txt) VALUES (?, ?)");
    insert.run(
      12517,
      "Activate a random skill from the list: 1) For 2 turns, bypass att. absorb, damage absorb, and combo absorb shield effects; For 2 turns, change all enemies to Fire Att., 2) For 2 turns, bypass att. absorb, damage absorb, and combo absorb shield effects; For 2 turns, change all enemies to Water Att."
    );
    insert.run(1, "For 2 turns, bypass att. absorb and damage absorb shield effects");
    insert.run(2, "For 1 turn, bypass combo absorb shield effects");
    insert.run(3, "For 3 turns, bypass void damage shield effects");
    const params: unknown[] = [];
    const where = allChipsWhere("s.txt", params);
    const ids = db
      .prepare(`SELECT id FROM s WHERE ${where} ORDER BY id`)
      .all(...params)
      .map((r) => (r as { id: number }).id);
    db.close();
    assert.deepEqual(ids, [12517]);
  });

  const seedDb = path.join(root, "seed/dadguide.sqlite");
  it(
    "finds 12517 with all three chips in the seed DB",
    {
      skip:
        existsSync(seedDb) && statSync(seedDb).isFile()
          ? false
          : "seed/dadguide.sqlite is not present",
    },
    () => {
      const db = new Database(seedDb, { readonly: true, fileMustExist: true });
      registerSqliteRegexp(db);
      const params: unknown[] = [];
      const where = allChipsWhere("a.desc_en", params);
      const ids = db
        .prepare(
          `SELECT m.monster_id AS id FROM monsters m
           JOIN active_skills a ON a.active_skill_id = m.active_skill_id
           WHERE ${where}`
        )
        .all(...params)
        .map((r) => (r as { id: number }).id);
      db.close();
      assert.ok(ids.includes(12517), `12517 missing from ${ids.length} matches`);
    }
  );

  it("keeps the clause duration for a list item", () => {
    const text =
      "For 3 turns, bypass att. absorb, damage absorb, and combo absorb shield effects; For 1 turn, reduce damage taken by 35%";
    for (const tag of TAGS) {
      const [re] = familyRegexes(tag);
      assert.equal(effectMatch(re, 0, text, null, null, 3, 3), 1, tag);
      assert.equal(effectMatch(re, 0, text, null, null, 1, 1), 0, tag);
    }
  });
});

describe("active effect loop", () => {
  const text14255 =
    "For 2 turns, bypass void damage shield effects; For 2 turns, bypass damage absorb shield effects; For 2 turns, create 1 spinner restricted to Wood, Dark, and Heal orbs; For 2 turns, set damage cap of self to 40,000,000,000";
  const text13413 =
    "For 8 turns, set damage cap of self to 26,000,000,000; For 3 turns, bypass att. absorb and damage absorb shield effects; For 3 turns, bypass void damage shield effects";
  const text8765 =
    "Create 2 spinners that change every 1.0s for 8 turns; For 8 turns, 2x orb move time; For 8 turns, 2x ATK for this monster; For 8 turns, set damage cap of self to 26,000,000,000";

  const families = (
    JSON.parse(
      readFileSync(
        path.join(root, "exports/patterns/effect_value_families.json"),
        "utf8"
      )
    ) as EffectValueFamiliesFile
  ).families;

  const regexOf = (id: string) => {
    const family = families.find((f) => f.id === id);
    assert.ok(family, id);
    return {
      regex: family.matchers[0].regex,
      group: family.matchers[0].value_group,
    };
  };

  const loops = (
    id: string,
    text: string,
    cd: number,
    charges: number,
    copies = 1
  ) => {
    const { regex, group } = regexOf(id);
    return effectLoopMatch(
      regex,
      group,
      text,
      null,
      null,
      null,
      null,
      cd,
      charges,
      null,
      copies
    );
  };

  it("keeps an effect up when duration is at least the charged cooldown", () => {
    assert.equal(effectDurationLoops(8, 10, 2), true);
    assert.equal(effectDurationLoops(3, 10, 2), false);
    assert.equal(effectDurationLoops(8, 18, 3), true);
    assert.equal(effectDurationLoops(2, 3, 1), false);
    assert.equal(effectDurationLoops(5, 5, 1), true);
    // Odd cooldowns round up. Equal to that rounded CD still loops.
    assert.equal(effectDurationLoops(5, 11, 2), false);
    assert.equal(effectDurationLoops(6, 11, 2), true);
    assert.equal(effectDurationLoops(8, null, 2), false);
    // A bad copy count must not fall back to a wider match.
    assert.equal(loopCopyCount(null), 1);
    assert.equal(loopCopyCount(4), null);
    assert.equal(effectDurationLoops(2, 3, 1, 4), false);
  });

  it("loops shorter effects when 2 or 3 copies share the cooldown", () => {
    // CD 3, no skill charge. A 2-turn effect needs a second copy.
    assert.equal(effectDurationLoops(2, 3, 1, 1), false);
    assert.equal(effectDurationLoops(2, 3, 1, 2), true);
    // CD 5 needs three copies before a 2-turn effect covers the gap.
    assert.equal(effectDurationLoops(2, 5, 1, 2), false);
    assert.equal(effectDurationLoops(2, 5, 1, 3), true);
    // 13413 absorb is 3 turns against a charged CD of 5.
    assert.equal(effectDurationLoops(3, 10, 2, 1), false);
    assert.equal(effectDurationLoops(3, 10, 2, 2), true);

    assert.equal(loops("bypass_void_damage", text14255, 3, 1, 1), 0);
    assert.equal(loops("bypass_void_damage", text14255, 3, 1, 2), 1);
    assert.equal(loops("bypass_dmg_absorb", text13413, 10, 2, 1), 0);
    assert.equal(loops("bypass_dmg_absorb", text13413, 10, 2, 2), 1);
  });

  it("matches the sample actives effect by effect", () => {
    // 14255: CD 3, no skill charge. Every effect lasts 2 turns.
    for (const id of [
      "bypass_void_damage",
      "bypass_dmg_absorb",
      "create_spinner",
      "damage_cap_buff",
    ]) {
      assert.equal(loops(id, text14255, 3, 1), 0, id);
    }

    // 13413: CD 10 + awk 51 → 5. Only the 8-turn damage cap loops.
    assert.equal(loops("damage_cap_buff", text13413, 10, 2), 1);
    assert.equal(loops("bypass_att_absorb", text13413, 10, 2), 0);
    assert.equal(loops("bypass_dmg_absorb", text13413, 10, 2), 0);
    assert.equal(loops("bypass_void_damage", text13413, 10, 2), 0);

    // 8765: CD 18 + awk 97 → 6. Every 8-turn effect loops.
    for (const id of [
      "create_spinner",
      "movetime_multiplier",
      "active_atk_buff_multiplier",
      "damage_cap_buff",
    ]) {
      assert.equal(loops(id, text8765, 18, 3), 1, id);
    }
  });

  it("loops an evolving skill against that stage's cooldown", () => {
    const text =
      "After each skill, evolve to the next: 1) Charge all allies' skills by 2 turns; Enhance all orbs 2) For 5 turns, 1.5x HP; For 5 turns, 1.5x orb move time; For 2 turns, bypass att. absorb and damage absorb shield effects";
    const hp = regexOf("hp_burst_multiplier");
    const move = regexOf("movetime_multiplier");
    const absorb = regexOf("bypass_dmg_absorb");
    // Parent CD is stage 1 (22). Stage list is unskilled stage 1 then stage 2.
    assert.equal(stageCooldownAt(text, text.indexOf("1.5x HP"), 22, "26,5"), 5);
    assert.equal(
      effectLoopMatch(hp.regex, hp.group, text, null, null, null, null, 22, 1, "26,5"),
      1
    );
    assert.equal(
      effectLoopMatch(move.regex, move.group, text, null, null, null, null, 22, 1, "26,5"),
      1
    );
    assert.equal(
      effectLoopMatch(absorb.regex, absorb.group, text, null, null, null, null, 22, 1, "26,5"),
      0
    );
    // Stage CD 5. Two copies still leave a 3-turn gap; three copies cover 2 turns.
    assert.equal(
      effectLoopMatch(absorb.regex, absorb.group, text, null, null, null, null, 22, 1, "26,5", 2),
      0
    );
    assert.equal(
      effectLoopMatch(absorb.regex, absorb.group, text, null, null, null, null, 22, 1, "26,5", 3),
      1
    );
    // Without the stage list, the 5-turn buff is compared to CD 22 and does not loop.
    assert.equal(
      effectLoopMatch(hp.regex, hp.group, text, null, null, null, null, 22, 1, null),
      0
    );
  });

  it("counts skill charge from regular, sync, and one super awakening", () => {
    const db = new Database(":memory:");
    db.exec(
      "CREATE TABLE m (id INTEGER, regular TEXT, super TEXT, sync INTEGER)"
    );
    const insert = db.prepare("INSERT INTO m VALUES (?, ?, ?, ?)");
    insert.run(1, "", "", null);
    insert.run(2, "(51)", "", null);
    insert.run(3, "(97)", "", null);
    insert.run(4, "(51),(51)", "", null);
    insert.run(5, "(51)", "(97),(51)", null);
    insert.run(6, "", "(51),(97)", null);
    insert.run(7, "", "", 97);
    const expr = skillChargeChargesPerTurnSql("regular", "super", "sync");
    const charge = (id: number) =>
      (db.prepare(`SELECT ${expr} AS n FROM m WHERE id = ?`).get(id) as { n: number })
        .n;
    assert.equal(charge(1), 1);
    assert.equal(charge(2), 2);
    assert.equal(charge(3), 3);
    assert.equal(charge(4), 3);
    assert.equal(charge(5), 4);
    // Both skill-charge options are supers: pick 97, do not add them.
    assert.equal(charge(6), 3);
    assert.equal(charge(7), 3);
    db.close();
  });

  it("applies loop in SQL using that card's cooldown and skill charge", () => {
    const db = new Database(":memory:");
    registerSqliteRegexp(db);
    db.exec(
      "CREATE TABLE m (id INTEGER, txt TEXT, cd INTEGER, regular TEXT, super TEXT, sync INTEGER)"
    );
    const insert = db.prepare("INSERT INTO m VALUES (?, ?, ?, ?, ?, ?)");
    insert.run(14255, text14255, 3, "", "", null);
    insert.run(13413, text13413, 10, "(51)", "", null);
    insert.run(8765, text8765, 18, "(97)", "", null);
    const charges = skillChargeChargesPerTurnSql("regular", "super", "sync");
    insert.run(5, "For 2 turns, bypass void damage shield effects", 5, "", "", null);
    const idsFor = (regex: string, group: number, copies = 1) =>
      (
        db
          .prepare(
            `SELECT id FROM m WHERE effect_loop(?, ?, txt, NULL, NULL, NULL, NULL, cd, ${charges}, NULL, ?, 0) = 1 ORDER BY id`
          )
          .all(regex, group, copies) as { id: number }[]
      ).map((r) => r.id);

    assert.deepEqual(idsFor("damage cap", 0), [8765, 13413]);
    assert.deepEqual(idsFor("bypass void damage shield", 0), []);
    assert.deepEqual(idsFor("spinner", 0), [8765]);
    assert.deepEqual(idsFor("(?<![+\\d.])(\\d+\\.?\\d*)x orb move time", 1), [8765]);
    assert.deepEqual(idsFor("(?<![+\\d.])(\\d+\\.?\\d*)x ATK for", 1), [8765]);
    // Two copies pull in the 2-turn and 3-turn effects that one copy cannot hold.
    assert.deepEqual(idsFor("damage cap", 0, 2), [8765, 13413, 14255]);
    assert.deepEqual(idsFor("bypass void damage shield", 0, 2), [13413, 14255]);
    // CD 5, 2 turns: only three copies close the gap.
    assert.deepEqual(idsFor("bypass void damage shield", 0, 3), [5, 13413, 14255]);
    db.close();
  });
});

describe("effect chip wording coverage", () => {
  const catalog = (
    JSON.parse(
      readFileSync(
        path.join(root, "exports/patterns/pad_generated_patterns.json"),
        "utf8"
      )
    ) as PatternsCatalogFile
  ).patterns;

  const hits = (regexes: string[], text: string) =>
    regexes.some((re) => new RegExp(re, "i").test(text));
  const chipHits = (
    skillType: "active_skill" | "leader_skill",
    tag: string,
    text: string
  ) => hits(tagRegexPatterns(catalog, skillType, tag), text);
  const fallbackHits = (tag: string, text: string) =>
    hits(tagFallbackPatterns(catalog, "active_skill", tag), text);

  const TEXT_14372 =
    "For 6 turns, 1.6x HP; For 6 turns, the board becomes 6x5; For 6 turns, 2x ATK for rightside ally, leftside ally, and self; For 6 turns, set damage cap of rightside ally, leftside ally, and self to 20,000,000,000";

  it("finds 14372 with Dmg Cap Break and HP Multiplier Burst (match all)", () => {
    const db = new Database(":memory:");
    registerSqliteRegexp(db);
    db.exec("CREATE TABLE s (id INTEGER PRIMARY KEY, txt TEXT)");
    const insert = db.prepare("INSERT INTO s (id, txt) VALUES (?, ?)");
    insert.run(14372, TEXT_14372);
    insert.run(1, "For 6 turns, 1.5x HP");
    insert.run(2, "For 1 turn, set damage cap of self to 50,000,000,000");
    insert.run(3, "For 2 turns, 1.5x HP; For 2 turns, set damage cap of self to 9,900,000,000");
    const params: unknown[] = [];
    const where = joinEffectClauses(
      ["damage_cap_increase_self", "enhanced_hp_burst"].flatMap(
        (tag) =>
          tagOrClauseSql(
            tagRegexPatterns(catalog, "active_skill", tag),
            "s.txt",
            params
          ) ?? []
      ),
      "all"
    );
    const found = db
      .prepare(`SELECT id FROM s WHERE ${where} ORDER BY id`)
      .all(...params)
      .map((r) => (r as { id: number }).id);
    db.close();
    assert.deepEqual(found, [3, 14372]);
  });

  // Every target list dadguide uses for the damage cap effect (survey of the live DB).
  // [text, Dmg Cap Break, Allies Dmg Cap Break]
  const CAP_CASES: [string, boolean, boolean][] = [
    ["For 3 turns, this monster's damage cap becomes 9,900,000,000", true, false],
    ["For 1 turn, set damage cap of self to 50,000,000,000", true, false],
    [
      "Freely move orbs for 5 seconds, and if 10 combos are reached, this monster's damage cap becomes 9,900,000,000 for 1 turn",
      true,
      false,
    ],
    ["For 6 turns, set damage cap of rightside ally, leftside ally, and self to 20,000,000,000", true, true],
    ["For 1 turn, set damage cap of self, leader, helper, and all subs to 20,000,000,000", true, true],
    ["For 2 turns, set damage cap of self and helper to 9,900,000,000", true, true],
    ["For 3 turns, set damage cap of leftside ally and self to 15,000,000,000", true, true],
    ["For 2 turns, set damage cap of Physical allies to 9,900,000,000", true, true],
    ["For 2 turns, set damage cap of Attacker and Devil allies to 9,900,000,000", true, true],
    ["For 2 turns, set damage cap of Wood allies to 20,000,000,000", true, true],
    ["For 2 turns, set damage cap of Fire and Dark allies to 20,000,000,000", true, true],
    ["For 2 turns, set damage cap of leader and helper to 20,000,000,000", true, true],
    ["For 1 turn, set damage cap of all subs to 20,000,000,000", true, true],
    ["For 5 turns, set damage cap of rightside ally to 40,000,000,000", true, true],
    ["For 1 turn, set damage cap of helper to 20,000,000,000", true, true],
    ["For 2 turns, 2x ATK for self; Unlock all orbs", false, false],
  ];

  it("matches every damage cap target list", () => {
    for (const [text, self, allies] of CAP_CASES) {
      assert.equal(chipHits("active_skill", "damage_cap_increase_self", text), self, text);
      assert.equal(chipHits("active_skill", "damage_cap_increase_allies", text), allies, text);
    }
  });

  it("matches self ATK bursts with decimals and inside ally lists", () => {
    const self = (text: string) => chipHits("active_skill", "enhanced_attack_self", text);
    assert.equal(self("For 2 turns, 3x ATK for this monster"), true);
    assert.equal(self("For 1 turn, 1.5x ATK for this monster"), true);
    assert.equal(self("If HP <= 50%: For 3 turns, 2.5x ATK for this monster"), true);
    assert.equal(self("For 6 turns, 2x ATK for rightside ally, leftside ally, and self"), true);
    assert.equal(self("For 3 turns, 1.5x ATK for leftside ally and self"), true);
    assert.equal(self("For 2 turns, 2x ATK for Fire Att."), false);
    assert.equal(self("For 2 turns, 2x ATK for all subs"), false);
  });

  it("matches every spinner creation wording", () => {
    const spinner = (text: string) => chipHits("active_skill", "create_spinner", text);
    assert.equal(spinner("Create 1 spinner that changes every 1.0s for 3 turns"), true);
    assert.equal(spinner("Create 4 spinners that change every 0.5s for 1 turn"), true);
    assert.equal(spinner("For 3 turns, create 1 spinner restricted to Fire, Water, and Wood orbs"), true);
    assert.equal(spinner("Create one spinner in the top-left corner"), true);
    assert.equal(spinner("Create 4 Fire-Water-Wood-restricted spinners at the corners of the board"), true);
    assert.equal(spinner("Change the top row to spinners"), true);
    assert.equal(spinner("Create 3 Fire orbs"), false);
  });

  it("matches orb creation over non-target orbs for attribute lists", () => {
    const overNon = (text: string) =>
      chipHits("active_skill", "create_orbs_over_non_specific", text);
    assert.equal(overNon("Create 3 Fire orbs over non Fire orbs"), true);
    assert.equal(overNon("Create 3 Fire and Water orbs over non Fire and Water orbs"), true);
    assert.equal(overNon("Create 1 Heal orb over non Heal orbs"), true);
    assert.equal(overNon("Create 3 Fire orbs over any orbs"), false);
  });

  // Official tag chips: text that dadguide leaves untagged (delayed activation,
  // newer target lists) must still be found through the catalog fallback regexes.
  // [tag key, text, expected]
  const FALLBACK_CASES: [string, string, boolean][] = [
    ["3", "[1 turn after activation] For 1 turn, 5x ATK for God type", true],
    ["3", "For 4 turns, 3x ATK for all monsters", true],
    ["3", "For 2 turns, 2x ATK for all subs", true],
    ["3", "For 6 turns, 2x ATK for rightside ally, leftside ally, and self", true],
    ["3", "For 4 turns, 1.5x ATK for team leader", true],
    ["3", "For 1 turn, +0.3x ATK & RCV for each Fire card in team", true],
    ["3", "For 1 turn, 20x ATK for this monster", false],
    // Self-only buffs belong to the Self ATK Burst chip, in either wording.
    ["3", "For 2 turns, 2x ATK for self", false],
    ["3", "For 2 turns, 2x ATK for self; Unlock all orbs", false],
    ["3", "For 2 turns, 2x ATK for self, leader, and helper", true],
    ["3", "For 2 turns, 2x ATK for self and helper", true],
    ["3", "For 1 turn, 2x ATK for this monster and all subs", true],
    ["3", "For 2 turns, 3x ATK for this monster and team leader", true],
    ["3", "For 2 turns, 3x ATK for this monster, team leader, and friend leader", true],
    ["3", "For 1 turn, 20x ATK for this monster; Unlock all orbs", false],
    ["21", "[2 turns after activation] For 5 turns, 3x RCV", true],
    ["21", "For 1 turn, +0.3x RCV for each Fire card in team", true],
    ["21", "For 1 turn, 0.5x RCV", false],
    ["21", "For 5 turns, 0x RCV", false],
    ["21", "Recover 20x RCV as HP", false],
    ["282", "[2 turns after activation] For 2 turns, bypass void damage shield effects", true],
    ["11", "[1 turn after activation] For 1 turn, reduce damage taken by 75%", true],
    ["11", "For 3 turns, reduce damage taken by 100%", false],
    ["12", "[8 turns after activation] For 3 turns, reduce damage taken by 100%", true],
    ["12", "For 3 turns, reduce damage taken by 50%", false],
    ["100", "For 5 turns, change the attribute of rightside ally and leftside ally to Light", true],
    ["100", "For 1 turn, change the attribute of all subs to Wood", true],
    ["100", "For 1 turn, change all enemies to Wood Att.", false],
    ["100", "For 3 turns, change the attribute of all enemies to Fire", false],
    ["100", "For 3 turns, change the attribute of all subs to Fire and deal 1 damage to all enemies", true],
    [
      "10",
      "Freely move orbs for 5 seconds, and if 10 combos are reached, this monster's damage cap becomes 9,900,000,000 for 1 turn",
      true,
    ],
    ["22", "Swap team leader with the sub in the 4th position", true],
    ["230", "Unlock all orbs; Change all orbs to Fire, Water, Wood, Light, Dark, and Heal Orbs", true],
    ["39", "Unlock all orbs; Change all orbs to Fire, Water, Wood, Light, Dark, and Heal Orbs", true],
    ["39", "Change Fire orbs to Water orbs", false],
  ];

  it("widens official tag chips with fallback text", () => {
    for (const [tag, text, expected] of FALLBACK_CASES) {
      assert.equal(fallbackHits(tag, text), expected, `${tag}: ${text}`);
    }
  });

  it("keeps fallback regexes on official tags and valid against their example", () => {
    const fallbacks = catalog.filter((p) => p.text_fallback === true);
    assert.ok(fallbacks.length > 0);
    for (const p of fallbacks) {
      assert.notEqual(p.tag_id, null, p.regex_pattern);
      assert.equal(
        new RegExp(p.regex_pattern, "i").test(p.example_matched_text),
        true,
        p.example_matched_text
      );
    }
    // Leader tags are exclusive dadguide categories; text would blur them.
    assert.deepEqual(
      fallbacks.filter((p) => p.skill_type !== "active_skill"),
      []
    );
  });

  it("ors the fallback text with the tag match in SQL", () => {
    const db = new Database(":memory:");
    registerSqliteRegexp(db);
    db.exec(`
      CREATE TABLE monsters (monster_id INTEGER PRIMARY KEY, active_skill_id INTEGER);
      CREATE TABLE active_skills_subskills (active_skill_id INTEGER, active_subskill_id INTEGER);
      CREATE TABLE active_subskills (active_subskill_id INTEGER PRIMARY KEY, tags TEXT);
      CREATE TABLE src (monster_id INTEGER PRIMARY KEY, active_skill_tags TEXT, txt TEXT);
    `);
    const insert = db.prepare("INSERT INTO src VALUES (?, ?, ?)");
    insert.run(1, "(3),(80)", "For 2 turns, 2x ATK for Fire Att.");
    insert.run(2, "", "[1 turn after activation] For 1 turn, 5x ATK for God type");
    insert.run(3, "(80)", "For 2 turns, 2x orb move time");
    insert.run(4, "", "For 1 turn, 20x ATK for this monster");
    const exprs = {
      activeTags: "_src.active_skill_tags",
      leaderTags: "_src.active_skill_tags",
      monsterId: "_src.monster_id",
    };
    const run = (withFallback: boolean) => {
      const params: unknown[] = [];
      const tagClause = appendEffectTagClause("active_skill", 3, exprs, params);
      const where = widenEffectTagClause(
        tagClause,
        withFallback
          ? tagOrClauseSql(
              tagFallbackPatterns(catalog, "active_skill", "3"),
              "_src.txt",
              params
            )
          : null
      );
      return db
        .prepare(`SELECT monster_id AS id FROM src AS _src WHERE ${where} ORDER BY id`)
        .all(...params)
        .map((r) => (r as { id: number }).id);
    };
    assert.deepEqual(run(false), [1]);
    assert.deepEqual(run(true), [1, 2]);
    db.close();
  });

  it("matches leader chip wording variants", () => {
    const leader = (tag: string, text: string) => chipHits("leader_skill", tag, text);

    const TRUE_DAMAGE = "additional_true_damage";
    assert.equal(leader(TRUE_DAMAGE, "1 additional true damage when matching 4 or more orbs"), true);
    assert.equal(leader(TRUE_DAMAGE, "1,000,000 additional true damage when matching 6 or more Wood orbs"), true);
    assert.equal(leader(TRUE_DAMAGE, "5,000,000 additional true damage when matching 7 or more combos"), true);
    assert.equal(leader(TRUE_DAMAGE, "3,000,000 additional true damage when matching Wood and Light"), true);
    assert.equal(leader(TRUE_DAMAGE, "3x ATK additional damage when matching orbs"), false);

    const MULTI = "enhanced_atk_multi_attribute_match";
    assert.equal(leader(MULTI, "4x ATK when matching Fire and Water"), true);
    assert.equal(leader(MULTI, "2.5x ATK and reduce damage taken by 50% when matching Dark and Fire"), true);
    assert.equal(leader(MULTI, "7x ATK and increase combo by 2 when matching Light and Dark at once"), true);
    assert.equal(leader(MULTI, "2x ATK & RCV when matching Wood and Dark"), true);
    assert.equal(leader(MULTI, "6x ATK and 4x RCV when matching Fire and Light"), true);
    assert.equal(leader(MULTI, "20x ATK and reduce damage taken by 50% when matching 2 Light combos"), false);

    const COMBO_BOTH = "enhanced_atk_combo_reduce_damage";
    assert.equal(leader(COMBO_BOTH, "25x ATK and reduce damage taken by 35% when matching 2+ Jammer combos"), true);
    assert.equal(leader(COMBO_BOTH, "20x ATK and reduce damage taken by 50% when 5 or more combos"), true);
    assert.equal(leader(COMBO_BOTH, "20x ATK and reduce damage taken by 50% when matching 2 Light combos"), true);
    assert.equal(leader(COMBO_BOTH, "Reduce damage taken by 70% when 7 or more combos"), false);

    const COMBO_SHIELD = "reduce_damage_combo_condition";
    assert.equal(leader(COMBO_SHIELD, "Reduce damage taken by 70% when 7 or more combos"), true);
    assert.equal(leader(COMBO_SHIELD, "Reduce damage taken by 50% when matching 2+ Heal combos"), true);
    assert.equal(leader(COMBO_SHIELD, "Reduce damage taken by 50% when matching 1 Jammer combos"), true);
    // An ATK & shield leader still gives the shield, in both combo wordings.
    assert.equal(leader(COMBO_SHIELD, "20x ATK and reduce damage taken by 50% when 5 or more combos"), true);
    assert.equal(leader(COMBO_SHIELD, "20x ATK and reduce damage taken by 50% when matching 2 Light combos"), true);

    const BLOB_BOTH = "enhanced_atk_connected_orbs_reduce_damage";
    assert.equal(leader(BLOB_BOTH, "8x ATK and reduce damage taken by 50% when matching 6 or more connected Wood orbs"), true);
    assert.equal(leader(BLOB_BOTH, "8x ATK and reduce damage taken by 50% when matching 6 or more connected Fire or Water orbs"), true);
    assert.equal(leader(BLOB_BOTH, "8x ATK and reduce damage taken by 50% when matching 5 or more connected orbs"), true);
    assert.equal(leader(BLOB_BOTH, "2.5x ATK when matching 4 or more connected Light orbs"), false);

    const BLOB_ATK = "enhanced_atk_connected_orbs";
    assert.equal(leader(BLOB_ATK, "2.5x ATK when matching 4 or more connected Light orbs"), true);
    assert.equal(leader(BLOB_ATK, "3x ATK when matching 5 or more connected Fire or Water orbs"), true);
    assert.equal(leader(BLOB_ATK, "2x ATK & RCV when matching 6 or more connected Fire orbs"), true);
    assert.equal(leader(BLOB_ATK, "4x ATK for each match of exactly 5 connected Dark orbs"), true);
    assert.equal(leader(BLOB_ATK, "3x ATK and 1.5x RCV when matching 5 or more connected Heal orbs"), true);
    // A shield anywhere before the condition makes it the ATK & Shield chip.
    const BLOB_SHIELD_LATE =
      "3x ATK and 1.5x RCV, reduce damage taken by 35% when matching 5 or more connected Heal orbs";
    assert.equal(leader(BLOB_ATK, BLOB_SHIELD_LATE), false);
    assert.equal(leader(BLOB_BOTH, BLOB_SHIELD_LATE), true);
    assert.equal(leader(BLOB_ATK, "8x ATK and reduce damage taken by 50% when matching 6 or more connected Wood orbs"), false);
    // Whatever sits between the ATK and the shield, exactly one chip takes it.
    for (const text of [
      "3x ATK and increase combo by 2, reduce damage taken by 25% when matching 5 or more connected Fire orbs",
      "3x ATK, 1.5x RCV, reduce damage taken by 25% when matching 5 or more connected Fire orbs",
      "2x ATK & RCV and reduce damage taken by 25% when matching 5 or more connected Fire orbs",
    ]) {
      assert.equal(leader(BLOB_BOTH, text), true, text);
      assert.equal(leader(BLOB_ATK, text), false, text);
    }
    assert.equal(leader(BLOB_BOTH, "3x ATK and increase combo by 2 when matching 5 or more connected Fire orbs"), false);

    const SKILL_USE = "enhanced_atk_skill_use";
    assert.equal(leader(SKILL_USE, "3x ATK on the turn a skill is used"), true);
    assert.equal(leader(SKILL_USE, "2.5x ATK & RCV on the turn a skill is used"), true);
    assert.equal(leader(SKILL_USE, "4x ATK for Wood Att. on the turn a skill is used"), true);
    assert.equal(leader(SKILL_USE, "2x ATK for God and Devil type on the turn a skill is used"), true);
    assert.equal(leader(SKILL_USE, "1.5x RCV on the turn a skill is used"), false);
  });

  it("splits attribute change into an ally chip and an enemy chip", () => {
    const groups = JSON.parse(
      readFileSync(path.join(root, "exports/patterns/patterns_group.json"), "utf8")
    ) as {
      active_skill_filters: {
        tags: { tag_id: number | null; tag_name_en: string; label: string }[];
      }[];
    };
    const labels = new Map(
      groups.active_skill_filters.flatMap((c) =>
        c.tags.map((t) => [
          t.tag_id != null ? String(t.tag_id) : t.tag_name_en,
          t.label,
        ])
      )
    );
    assert.equal(labels.get("100"), "Ally Att. Change");
    assert.equal(labels.get("enemy_attribute_change"), "Enemy Att. Change");

    const enemy = (text: string) =>
      chipHits("active_skill", "enemy_attribute_change", text);
    // Ally chip: dadguide tag 100 (own Att.) plus this text for ally targets.
    const ally = (text: string) => fallbackHits("100", text);

    // Wording of the live DB: 13462, 14100, and each target list in use.
    const ALLY_TEXTS = [
      "For 5 turns, 1.5x HP; For 5 turns, change the attribute of rightside ally and leftside ally to Light; For 5 turns, 2x ATK for rightside ally, leftside ally, and self",
      "If 7 or more Fire are on the board: Charge all allies' skills by 4 turns; For 35 turns, change the attribute of rightside ally to Fire",
      "For 4 turns, change the attribute of self, rightside ally, and leftside ally to Wood",
      "For 1 turn, change the attribute of all subs to Wood",
      "For 1 turn, change the attribute of all allies to Dark",
      "For 1 turn, change the attribute of helper to Water",
      "For 3 turns, change the attribute of leader and helper to Light",
      "For 2 turns, change the attribute of self to Dark",
    ];
    const ENEMY_TEXTS = [
      "For 1 turn, change all enemies to Wood Att.",
      "For 3 turns, change all enemies to Fire Att.",
      "Change all enemies to Dark Att.",
      "If 3 or more Light are on the board: For 1 turn, change all enemies to Light Att.",
    ];
    for (const text of ALLY_TEXTS) {
      assert.equal(ally(text), true, text);
      assert.equal(enemy(text), false, text);
    }
    for (const text of ENEMY_TEXTS) {
      assert.equal(enemy(text), true, text);
      assert.equal(ally(text), false, text);
    }
    const both =
      "For 1 turn, change the attribute of all subs to Wood; For 1 turn, change all enemies to Wood Att.";
    assert.equal(ally(both), true);
    assert.equal(enemy(both), true);
    assert.equal(enemy("Deal 30 Fire damage to all Water Att. enemies"), false);
    assert.equal(enemy("Change own Att. to Fire for 3 turns"), false);
  });

  it("tunes ally and enemy attribute changes by their own turns", () => {
    const families = (
      JSON.parse(
        readFileSync(
          path.join(root, "exports/patterns/effect_value_families.json"),
          "utf8"
        )
      ) as EffectValueFamiliesFile
    ).families;
    const regexOf = (id: string, chip: string) => {
      const family = families.find((f) => f.id === id);
      assert.ok(family, id);
      assert.deepEqual(family.tags?.active_skill, [chip], id);
      return family.matchers[0].regex;
    };
    const allyRe = regexOf("attribute_change", "100");
    const enemyRe = regexOf("enemy_attribute_change", "enemy_attribute_change");
    const text =
      "For 5 turns, change the attribute of rightside ally to Fire; For 1 turn, change all enemies to Fire Att.";
    assert.equal(effectMatch(allyRe, 0, text, null, null, 5, 5), 1);
    assert.equal(effectMatch(allyRe, 0, text, null, null, 1, 1), 0);
    assert.equal(effectMatch(enemyRe, 0, text, null, null, 1, 1), 1);
    assert.equal(effectMatch(enemyRe, 0, text, null, null, 5, 5), 0);
    assert.equal(
      effectMatch(allyRe, 0, "Change own Att. to Fire for 3 turns", null, null, 3, 3),
      1
    );
  });

  it("applies the turn filter to ally attribute changes", () => {
    const family = (
      JSON.parse(
        readFileSync(
          path.join(root, "exports/patterns/effect_value_families.json"),
          "utf8"
        )
      ) as EffectValueFamiliesFile
    ).families.find((f) => f.id === "attribute_change")!;
    const [re] = family.matchers.map((m) => m.regex);
    const text = "For 5 turns, change the attribute of rightside ally and leftside ally to Light";
    assert.equal(effectMatch(re, 0, text, null, null, 5, 5), 1);
    assert.equal(effectMatch(re, 0, text, null, null, 1, 1), 0);
  });

  const loadFamilies = () =>
    (
      JSON.parse(
        readFileSync(
          path.join(root, "exports/patterns/effect_value_families.json"),
          "utf8"
        )
      ) as EffectValueFamiliesFile
    ).families;

  const chipDb = () => {
    const db = new Database(":memory:");
    registerSqliteRegexp(db);
    db.exec(`
      CREATE TABLE monsters (monster_id INTEGER PRIMARY KEY, active_skill_id INTEGER);
      CREATE TABLE active_skills_subskills (active_skill_id INTEGER, active_subskill_id INTEGER);
      CREATE TABLE active_subskills (active_subskill_id INTEGER PRIMARY KEY, tags TEXT);
      CREATE TABLE src (monster_id INTEGER PRIMARY KEY, active_skill_tags TEXT, leader_skill_tags TEXT, txt TEXT, cd INTEGER);
    `);
    return db;
  };
  const CHIP_EXPRS = {
    activeTags: "_src.active_skill_tags",
    leaderTags: "_src.leader_skill_tags",
    monsterId: "_src.monster_id",
  };
  const LOOP_COLUMNS = {
    cooldownExpr: "_src.cd",
    chargesPerTurnExpr: "1",
    stageCooldownsExpr: "''",
  };

  /** Same composition as PatternSearchService.buildPatternWhere. */
  const searchIds = (
    db: Database.Database,
    families: EffectValueFamily[],
    chips: string[],
    patternMatch: "any" | "all",
    ranges: EffectValueRangeInput[] = []
  ): number[] => {
    const byId = new Map(families.map((f) => [f.id, f]));
    const params: unknown[] = [];
    const clauses: string[] = [];
    for (const tagKey of chips) {
      const clause = effectChipClauseSql(
        catalog,
        { skillType: "active_skill", tagKey },
        CHIP_EXPRS,
        "_src.txt",
        params
      );
      assert.ok(clause, tagKey);
      const tuning = ranges
        .filter((r) =>
          (byId.get(r.familyId)?.tags?.active_skill ?? []).includes(tagKey)
        )
        .map((r) =>
          effectRangeClauseForFamilies(
            (id) => byId.get(id),
            r,
            () => "_src.txt",
            params,
            LOOP_COLUMNS
          )
        )
        .filter((c): c is string => c != null);
      clauses.push(tuning.length ? `(${[clause, ...tuning].join(" AND ")})` : clause);
    }
    const where = joinEffectClauses(clauses, patternMatch);
    return db
      .prepare(`SELECT monster_id AS id FROM src AS _src WHERE ${where} ORDER BY id`)
      .all(...params)
      .map((r) => (r as { id: number }).id);
  };

  it("builds a chip clause from the tag, its fallback text, and tuning ranges", () => {
    const db = chipDb();
    const families = loadFamilies();
    const insert = db.prepare("INSERT INTO src VALUES (?, ?, '', ?, ?)");
    insert.run(1, "(3)", "For 2 turns, 2x ATK for Fire Att.", 10);
    insert.run(2, "", "[1 turn after activation] For 1 turn, 5x ATK for God type", 10);
    insert.run(3, "(3)", "For 2 turns, 2x ATK for Fire Att.; For 2 turns, 1.5x HP", 10);
    insert.run(4, "", "For 6 turns, 1.6x HP", 10);
    insert.run(5, "", "For 1 turn, 20x ATK for this monster", 10);

    const ATK = "3";
    const HP = "enhanced_hp_burst";
    assert.deepEqual(searchIds(db, families, [ATK], "all"), [1, 2, 3]);
    assert.deepEqual(searchIds(db, families, [HP], "all"), [3, 4]);
    assert.deepEqual(searchIds(db, families, [ATK, HP], "all"), [3]);
    assert.deepEqual(searchIds(db, families, [ATK, HP], "any"), [1, 2, 3, 4]);

    // Tuning sits between the two chips, so a wrong param order shows up here.
    const atkTurns = (turnMin: number): EffectValueRangeInput => ({
      familyId: "active_atk_buff_multiplier",
      skillType: "active_skill",
      min: null,
      max: null,
      turnMin,
      turnMax: null,
    });
    assert.deepEqual(searchIds(db, families, [ATK, HP], "any", [atkTurns(2)]), [1, 3, 4]);
    assert.deepEqual(searchIds(db, families, [ATK, HP], "all", [atkTurns(2)]), [3]);
    assert.deepEqual(searchIds(db, families, [ATK, HP], "all", [atkTurns(3)]), []);

    // A leader tag chip is the tag match alone.
    const leaderParams: unknown[] = [];
    assert.equal(
      effectChipClauseSql(
        catalog,
        { skillType: "leader_skill", tagKey: "25" },
        CHIP_EXPRS,
        "_src.txt",
        leaderParams
      ),
      appendEffectTagClause("leader_skill", 25, CHIP_EXPRS, [])
    );
    assert.deepEqual(leaderParams, ["25"]);
    db.close();
  });

  it("keeps enemy-only skills out of the ally attribute chip", () => {
    const db = chipDb();
    const families = loadFamilies();
    const insert = db.prepare("INSERT INTO src VALUES (?, ?, '', ?, ?)");
    insert.run(1, "(100)", "Change own Att. to Fire for 3 turns", 10);
    insert.run(2, "", "For 35 turns, change the attribute of rightside ally to Fire", 10);
    insert.run(3, "(140)", "Change all enemies to Wood Att.", 10);
    insert.run(4, "(140)", "For 1 turn, change all enemies to Wood Att.", 10);
    insert.run(
      5,
      "(100),(140)",
      "Change own Att. to Water for 10 turns; Change all enemies to Water Att.",
      10
    );
    const ALLY = "100";
    const ENEMY = "enemy_attribute_change";
    assert.deepEqual(searchIds(db, families, [ALLY], "all"), [1, 2, 5]);
    assert.deepEqual(searchIds(db, families, [ENEMY], "all"), [3, 4, 5]);
    assert.deepEqual(searchIds(db, families, [ALLY, ENEMY], "all"), [5]);
    db.close();
  });

  it("treats an enemy attribute change with no duration as permanent", () => {
    const families = loadFamilies();
    const ally = families.find((f) => f.id === "attribute_change")!;
    const enemy = families.find((f) => f.id === "enemy_attribute_change")!;
    assert.equal(enemy.no_duration_is_permanent, true);
    assert.notEqual(ally.no_duration_is_permanent, true);
    const enemyRe = enemy.matchers[0].regex;
    const allyRe = ally.matchers[0].regex;

    const PERMANENT = "Change all enemies to Wood Att.";
    const TIMED = "For 1 turn, change all enemies to Wood Att.";
    // Card 14052: timed own change next to a permanent enemy change.
    const MIXED =
      "Change own Att. to Water for 10 turns; Unlock all orbs; Change all enemies to Water Att.";

    // Without the flag a clause with no duration never matches a turn filter.
    assert.equal(effectMatch(enemyRe, 0, PERMANENT, null, null, 3, null), 0);
    // Permanent satisfies every turn count: a minimum, a maximum, an exact value.
    assert.equal(effectMatch(enemyRe, 0, PERMANENT, null, null, 3, null, 1), 1);
    assert.equal(effectMatch(enemyRe, 0, PERMANENT, null, null, null, 2, 1), 1);
    assert.equal(effectMatch(enemyRe, 0, PERMANENT, null, null, 5, 5, 1), 1);
    // A stated duration is still checked.
    assert.equal(effectMatch(enemyRe, 0, TIMED, null, null, 3, null, 1), 0);
    assert.equal(effectMatch(enemyRe, 0, TIMED, null, null, 1, 1, 1), 1);
    assert.equal(effectMatch(enemyRe, 0, MIXED, null, null, 99, null, 1), 1);
    assert.equal(effectMatch(allyRe, 0, MIXED, null, null, 10, 10), 1);
    assert.equal(effectMatch(allyRe, 0, MIXED, null, null, 99, null), 0);

    // Loop: a permanent effect stays up whatever the cooldown.
    const loop = (text: string, permanent: number) =>
      effectLoopMatch(enemyRe, 0, text, null, null, null, null, 20, 1, "", 1, permanent);
    assert.equal(loop(PERMANENT, 1), 1);
    assert.equal(loop(PERMANENT, 0), 0);
    assert.equal(loop(TIMED, 1), 0);

    const db = chipDb();
    const insert = db.prepare("INSERT INTO src VALUES (?, ?, '', ?, ?)");
    insert.run(1, "", PERMANENT, 20);
    insert.run(2, "", TIMED, 20);
    insert.run(3, "", "For 3 turns, change all enemies to Fire Att.", 20);
    insert.run(4, "(100)", MIXED, 20);
    insert.run(5, "", "For 5 turns, change the attribute of rightside ally to Fire", 20);
    insert.run(6, "(100)", "Change own Att. to Fire", 20);
    const enemyRange = (over: Partial<EffectValueRangeInput>): EffectValueRangeInput => ({
      familyId: "enemy_attribute_change",
      skillType: "active_skill",
      min: null,
      max: null,
      ...over,
    });
    const ENEMY = "enemy_attribute_change";
    assert.deepEqual(searchIds(db, families, [ENEMY], "all"), [1, 2, 3, 4]);
    assert.deepEqual(
      searchIds(db, families, [ENEMY], "all", [enemyRange({ turnMin: 3 })]),
      [1, 3, 4]
    );
    assert.deepEqual(
      searchIds(db, families, [ENEMY], "all", [enemyRange({ turnMax: 1 })]),
      [1, 2, 4]
    );
    assert.deepEqual(
      searchIds(db, families, [ENEMY], "all", [enemyRange({ loop: true })]),
      [1, 4]
    );
    // The ally family has no such flag: an own change with no duration stays out.
    assert.deepEqual(
      searchIds(db, families, ["100"], "all", [
        {
          familyId: "attribute_change",
          skillType: "active_skill",
          min: null,
          max: null,
          turnMin: 1,
        },
      ]),
      [4, 5]
    );
    db.close();
  });

  it("matches own, ally, and enemy changes for an unscoped attribute change range", () => {
    const db = chipDb();
    const families = loadFamilies();
    const byId = new Map(families.map((f) => [f.id, f]));
    const insert = db.prepare("INSERT INTO src VALUES (?, ?, '', ?, ?)");
    insert.run(1, "", "Change own Att. to Fire for 3 turns", 10);
    insert.run(2, "", "For 3 turns, change all enemies to Fire Att.", 10);
    insert.run(3, "", "For 1 turn, change all enemies to Fire Att.", 10);
    insert.run(4, "", "For 3 turns, 2x ATK for Fire Att.", 10);
    insert.run(5, "", "Change all enemies to Fire Att.", 10);
    insert.run(6, "", "For 3 turns, change the attribute of all subs to Fire", 10);
    const run = (range: EffectValueRangeInput, withLoop = false) => {
      const params: unknown[] = [];
      const where = effectRangeClauseForFamilies(
        (id) => byId.get(id),
        range,
        () => "_src.txt",
        params,
        withLoop ? LOOP_COLUMNS : null
      );
      assert.ok(where);
      return db
        .prepare(`SELECT monster_id AS id FROM src AS _src WHERE ${where} ORDER BY id`)
        .all(...params)
        .map((r) => (r as { id: number }).id);
    };
    const bare = { familyId: "attribute_change", min: null, max: null, turnMin: 3, turnMax: 3 };
    // Old share links: "attribute change" meant own or enemy, with no chip
    // scope. Nothing they matched is lost; ally targets and permanent enemy
    // changes now match as well.
    assert.deepEqual(run(bare), [1, 2, 5, 6]);
    // Scoped to the ally chip it stays ally-only.
    assert.deepEqual(run({ ...bare, skillType: "active_skill" }), [1, 6]);
    // Loop against a 10-turn cooldown: only the permanent change stays up.
    assert.deepEqual(
      run({ familyId: "attribute_change", min: null, max: null, loop: true }, true),
      [5]
    );
    assert.throws(
      () => run({ familyId: "attribute_change", min: null, max: null, loop: true }),
      { name: "EffectRangeInputError", message: "Loop effect filter requires active skill cooldown." }
    );
    assert.throws(
      () =>
        run(
          {
            familyId: "attribute_change",
            min: null,
            max: null,
            loop: true,
            loopCopies: 4 as unknown as 1,
          },
          true
        ),
      { name: "EffectRangeInputError", message: "Loop copies must be 1, 2, or 3." }
    );
    for (const family of families) {
      for (const id of family.legacy_unscoped_family_ids ?? []) {
        assert.ok(byId.has(id), `${family.id} → ${id}`);
      }
    }
    assert.throws(
      () =>
        effectRangeClauseForFamilies(
          (id) => byId.get(id),
          { familyId: "no_such_family", min: 1, max: null },
          () => "_src.txt",
          [],
          null
        ),
      EffectRangeInputError
    );
    db.close();
  });

  it("tunes scaling ATK and RCV buffs by turns", () => {
    const families = loadFamilies();
    const matches = (
      familyId: string,
      text: string,
      turnMin: number | null,
      turnMax: number | null,
      min: number | null = null
    ) => {
      const family = families.find((f) => f.id === familyId)!;
      return family.matchers.some(
        (m) =>
          effectMatch(m.regex, m.value_group, text, min, null, turnMin, turnMax) === 1
      );
    };
    const ATK = "active_atk_buff_multiplier";
    const RCV = "rcv_burst_multiplier";
    const SCALING_ATK = [
      "For 1 turn, increase ATK by 30% for each Skill Boost awakening on the team",
      "For 1 turn, +0.3x ATK for each Fire or Water card in team",
      "For 1 turn, +0.15x ATK & RCV for each instance of Physical, Attacker, or Devil in team",
    ];
    for (const text of SCALING_ATK) {
      assert.equal(matches(ATK, text, 1, 1), true, text);
      assert.equal(matches(ATK, text, 2, null), false, text);
    }
    const SCALING_RCV = [
      "For 1 turn, +0.3x RCV for each Fire card in team",
      "For 1 turn, +0.15x ATK & RCV for each instance of Physical, Attacker, or Devil in team",
    ];
    for (const text of SCALING_RCV) {
      assert.equal(matches(RCV, text, 1, 1), true, text);
      assert.equal(matches(RCV, text, 2, null), false, text);
    }
    // Fixed multipliers still obey the value range.
    assert.equal(matches(ATK, "For 2 turns, 2x ATK for Fire Att.", 2, 2, 2), true);
    assert.equal(matches(ATK, "For 2 turns, 2x ATK for Fire Att.", 2, 2, 3), false);
  });

  it("keeps every catalog regex fast on a long digit run", () => {
    const digits = "9".repeat(3000);
    for (const p of catalog) {
      assert.equal(p.regex_pattern.includes("\\d+\\.?\\d*"), false, p.regex_pattern);
      assert.equal(p.regex_pattern.includes("\\d+,?\\d*"), false, p.regex_pattern);
      const started = Date.now();
      new RegExp(p.regex_pattern, "i").test(digits);
      assert.ok(Date.now() - started < 1000, `slow: ${p.regex_pattern}`);
    }
    const self = tagRegexPatterns(catalog, "active_skill", "enhanced_attack_self");
    assert.equal(hits(self, "For 1 turn, 2.5x ATK for this monster"), true);
    const trueDamage = tagRegexPatterns(catalog, "leader_skill", "additional_true_damage");
    assert.equal(hits(trueDamage, "1,000,000 additional true damage when matching 6 or more Wood orbs"), true);
  });
});
