import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from "@nestjs/common";
import * as fs from "node:fs";
import * as path from "node:path";
import type {
  EffectLoopColumns,
  EffectValueFamiliesFile,
  EffectValueFamily,
  EffectValueRangeInput,
} from "./effect-value-types";
import {
  EffectRangeInputError,
  effectRangeClauseForFamilies,
} from "./effect-range-sql";
import type { SkillType } from "./pattern-types";

function resolveConfigPath(envKey: string, fallback: string): string {
  const fromEnv = process.env[envKey]?.trim();
  const rel = fromEnv || fallback;
  return path.isAbsolute(rel) ? rel : path.join(process.cwd(), rel);
}

/**
 * Loads the numeric effect-value family manifest and turns user ranges into
 * SQL using the `effect_match()` / `effect_loop()` SQLite functions.
 */
@Injectable()
export class EffectValueCatalogService implements OnModuleInit {
  private families: EffectValueFamily[] = [];
  private byId = new Map<string, EffectValueFamily>();

  onModuleInit(): void {
    this.families = this.readFamilies().families;
    this.byId = new Map(this.families.map((f) => [f.id, f]));
  }

  private readFamilies(): EffectValueFamiliesFile {
    const filePath = resolveConfigPath(
      "EFFECT_VALUE_FAMILIES_PATH",
      "exports/patterns/effect_value_families.json"
    );
    if (!fs.existsSync(filePath)) {
      // Optional file: the rest of search keeps working without it.
      return { families: [] };
    }
    try {
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw) as EffectValueFamiliesFile;
      if (!Array.isArray(parsed?.families)) throw new Error("invalid manifest");
      return parsed;
    } catch {
      throw new NotFoundException(
        `Invalid effect value families file: ${filePath}`
      );
    }
  }

  /** Manifest for the UI — drives the advanced-filter inputs. */
  getFamiliesManifest(): EffectValueFamiliesFile {
    return { families: this.families };
  }

  getFamily(familyId: string): EffectValueFamily | undefined {
    return this.byId.get(familyId);
  }

  /** One family's range clause; a bad range is a 400. */
  buildRangeClause(
    range: EffectValueRangeInput,
    columnExprFor: (skillType: SkillType) => string,
    params: unknown[],
    loopColumns?: EffectLoopColumns | null
  ): string | null {
    try {
      return effectRangeClauseForFamilies(
        (familyId) => this.byId.get(familyId),
        range,
        columnExprFor,
        params,
        loopColumns
      );
    } catch (err) {
      if (err instanceof EffectRangeInputError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
  }

  /**
   * Ranges that tune one selected effect chip: the family lists the chip's
   * tag key for that skill text, and the range is scoped to it.
   */
  rangesForTag(
    skillType: SkillType,
    tagKey: string,
    ranges: EffectValueRangeInput[] | undefined
  ): EffectValueRangeInput[] {
    if (!ranges?.length) return [];
    return ranges.filter(
      (r) =>
        r.skillType === skillType &&
        (this.byId.get(r.familyId)?.tags?.[skillType] ?? []).includes(tagKey)
    );
  }

  /** All families AND'ed together (each is an independent requirement). */
  buildWhere(
    ranges: EffectValueRangeInput[] | undefined,
    columnExprFor: (skillType: SkillType) => string,
    params: unknown[],
    loopColumns?: EffectLoopColumns | null
  ): string | null {
    if (!ranges?.length) return null;
    const clauses: string[] = [];
    for (const range of ranges) {
      const clause = this.buildRangeClause(
        range,
        columnExprFor,
        params,
        loopColumns
      );
      if (clause) clauses.push(clause);
    }
    if (!clauses.length) return null;
    return `(${clauses.join(" AND ")})`;
  }
}
