import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import cardBackground from "../assets/pad/background.png";
import {
  SCREENSHOT_IGNORE_ATTR,
  copyElementImageToClipboard,
} from "../lib/copy-element-image";
import { useMonsterNameTranslation } from "../hooks/useLiveMonsterNames";
import { monsterRowId } from "../lib/filters";
import { listedMonsterId } from "../lib/result-id-scope";
import {
  ASSIST_RESONANCE_AWAKENING_ID,
  monsterHasAwakening,
  parseRegularAwakenings,
  resolvePrefixedAwakeningIds,
  resolveSuperAwakeningIds,
} from "../lib/awakenings";
import {
  buildAssistResonanceSearchUrl,
  buildMonsterGoogleSearchUrl,
} from "../lib/monster-search-url";
import {
  formatActiveSkillDesc,
  hasEvoStageCooldowns,
  parseActiveSkillStageCooldowns,
} from "../lib/format-active-skill-desc";
import { parseMonsterTypeIds } from "../lib/monster-types";
import { PAD_AWAKENING, PAD_CARD_VISUAL, PAD_SKILL_FIT } from "../lib/pad-constants";
import { useFitFontSize } from "../hooks/useFitFontSize";
import type { MonsterRecord } from "../types";
import { AwakeningIconList } from "./AwakeningIconList";
import { ActiveSkillVanishAddLine } from "./ActiveSkillVanishAddLine";
import { ActiveSkillVoidSuperGravityLine } from "./ActiveSkillVoidSuperGravityLine";
import { ActiveSkillDescText } from "./ActiveSkillDescText";
import { LeaderSkillDescText } from "./LeaderSkillDescText";
import {
  formatActiveSkillCooldown,
  StarRow,
  StatRow,
} from "./monster-card-shared";
import { parseMonsterAttributeIds } from "../lib/monster-attributes";
import { MonsterAttributeStrip } from "./MonsterAttributeStrip";
import { FramedMonsterIcon } from "./FramedMonsterIcon";
import { MonsterCardIconGroup } from "./MonsterCardIconGroup";
import { MonsterChangeTargetStrip } from "./MonsterChangeTargetStrip";
import { MonsterPortrait } from "./MonsterPortrait";
import { MonsterTypeStrip } from "./MonsterTypeStrip";
import { SuperAwakeningStrip } from "./SuperAwakeningStrip";

const COMPACT_AWAKENING_ICON_SIZE = 16;

/** Level, plus bonuses and cost as printed on an in-game screenshot (translate / custom cards). */
export type CardStatsMeta = {
  level?: number | null;
  maxLevel?: number | null;
  plusHp?: number | null;
  plusAtk?: number | null;
  plusRcv?: number | null;
  cost?: number | null;
};

function plusText(value: number | null | undefined): string | null {
  return value != null && value > 0 ? `(+${value})` : null;
}

function formatStatsMeta(meta: CardStatsMeta | null | undefined): string | null {
  if (!meta) return null;
  const parts: string[] = [];
  if (meta.level != null) {
    parts.push(meta.maxLevel != null ? `Lv.${meta.level} / ${meta.maxLevel}` : `Lv.${meta.level}`);
  } else if (meta.maxLevel != null) {
    parts.push(`Max Lv.${meta.maxLevel}`);
  }
  if (meta.cost != null) parts.push(`Cost ${meta.cost}`);
  return parts.length ? parts.join(" · ") : null;
}

type Props = {
  row: MonsterRecord;
  evoActive?: boolean;
  collabActive?: boolean;
  onOpenEvo?: () => void;
  onOpenCollab?: () => void;
  changeTargetIds?: number[];
  onSelectChangeTarget?: (monsterId: number) => void;
  changeTargetLoadingId?: number | null;
  /** Pre-transform forms; shown as a "Revert" strip using `onSelectChangeTarget`. */
  revertTargetIds?: number[];
  /** Mobile sidebar: hide hero art, tighter layout. */
  compact?: boolean;
  /** Keep the name on one line, cut with an ellipsis (mobile sidebar). */
  singleLineName?: boolean;
  /** Override full art URL (blob / data). */
  artSrc?: string | null;
  /** Override icon URL (blob / data). */
  iconSrc?: string | null;
  /** Show attribute strip (used by custom card preview). */
  showAttributes?: boolean;
  /** Render attribute frames on the stats/header icon (PAD corners). */
  framedIcon?: boolean;
  /** Hide Google / Assist Resonance links (export / custom card). */
  hideUtilityLinks?: boolean;
  /** Show a header button that copies the whole card as a PNG to the clipboard. */
  copyImageButton?: boolean;
  /** Secondary name (e.g. the original Japanese name) shown smaller under the name. */
  nameSub?: string | null;
  /** Level / plus / cost line as printed on a screenshot. */
  statsMeta?: CardStatsMeta | null;
};

const PILL_BUTTON_CLASS =
  "rounded border border-[#6b4f2a]/90 bg-[#2f2118]/95 px-1.5 py-0.5 text-[#e8dcc8] shadow-md transition-colors hover:border-[#c9a84a] hover:text-white";
const PILL_BUTTON_STYLE: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  lineHeight: 1.25,
};

type CopyImageState = "idle" | "copying" | "copied" | "failed";
const COPY_IMAGE_FEEDBACK_MS = 1800;

function CopyImageButton({
  targetRef,
  onExportLayoutChange,
}: {
  targetRef: RefObject<HTMLElement | null>;
  /** Switches the card to its export layout (e.g. the full name) around the capture. */
  onExportLayoutChange?: (exporting: boolean) => void;
}) {
  const [state, setState] = useState<CopyImageState>("idle");
  const [error, setError] = useState<string | null>(null);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimer.current != null) window.clearTimeout(resetTimer.current);
    };
  }, []);

  const scheduleReset = () => {
    if (resetTimer.current != null) window.clearTimeout(resetTimer.current);
    resetTimer.current = window.setTimeout(() => {
      setState("idle");
      setError(null);
    }, COPY_IMAGE_FEEDBACK_MS);
  };

  const handleCopy = async () => {
    const element = targetRef.current;
    if (!element || state === "copying") return;
    setState("copying");
    setError(null);
    try {
      await copyElementImageToClipboard(element, async () => {
        onExportLayoutChange?.(true);
        // Let the export layout render before it is measured and captured.
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      });
      setState("copied");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Copy failed");
      setState("failed");
    } finally {
      onExportLayoutChange?.(false);
    }
    scheduleReset();
  };

  // The label stays "Copy" while capturing so the header layout in the image
  // matches what is on screen.
  const label =
    state === "copied" ? "Copied!" : state === "failed" ? "Failed" : "Copy";
  const stateClass =
    state === "copied"
      ? "!border-[#6b8f3c] !text-[#b6e07a]"
      : state === "failed"
        ? "!border-[#b23b3b] !text-[#ff9c9c]"
        : "";

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      disabled={state === "copying"}
      aria-busy={state === "copying"}
      aria-live="polite"
      title={error ?? "Copy this card as an image to the clipboard"}
      style={PILL_BUTTON_STYLE}
      className={`shrink-0 disabled:cursor-wait ${PILL_BUTTON_CLASS} ${stateClass}`}
      {...{ [SCREENSHOT_IGNORE_ATTR]: "" }}
    >
      {label}
    </button>
  );
}

function RelationToggleButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.25 }}
      className={`rounded border px-1.5 py-0.5 shadow-md transition-colors ${
        active
          ? "border-[#ffd54f] bg-[#5c4a12] text-[#ffe082]"
          : "border-[#6b4f2a]/90 bg-[#2f2118]/95 text-[#e8dcc8] hover:border-[#c9a84a] hover:text-white"
      }`}
    >
      {label}
    </button>
  );
}

function LinkPillButton({
  href,
  title,
  className = "",
  style,
  children,
}: {
  href: string;
  title?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.25, ...style }}
      className={`rounded border border-[#6b4f2a]/90 bg-[#2f2118]/95 px-1.5 py-0.5 text-[#e8dcc8] shadow-md transition-colors hover:border-[#c9a84a] hover:text-white ${className}`}
    >
      {children}
    </a>
  );
}

const SKILL_BLOCK_LABEL: Record<"active" | "leader" | "assist", string> = {
  active: "Skill",
  leader: "Leader Skill",
  assist: "Assist Skill",
};

export function SkillBlock({
  kind,
  title,
  body,
  cooldown,
  vanishGrantedAwokenIds,
  voidSuperGravityTurns,
  stageCooldowns,
  compact = false,
}: {
  kind: "active" | "leader" | "assist";
  title: string;
  body: string;
  cooldown?: string | null;
  vanishGrantedAwokenIds?: number[] | null;
  voidSuperGravityTurns?: number | null;
  stageCooldowns?: number[] | null;
  compact?: boolean;
}) {
  const badge =
    kind === "active"
      ? "bg-[linear-gradient(180deg,#5b8fd4_0%,#3d6aa8_100%)]"
      : kind === "assist"
        ? "bg-[linear-gradient(180deg,#4caf7d_0%,#2e7d55_100%)]"
        : "bg-[linear-gradient(180deg,#d4843a_0%,#a85c1a_100%)]";
  const isActiveKind = kind === "active" || kind === "assist";

  return (
    <section
      className={`relative rounded-md border border-[#8b6914]/70 bg-[#2a1f14]/90 ${
        compact ? "mt-1 px-2 pb-2 pt-3" : "mt-2 px-2.5 pb-3 pt-4"
      }`}
    >
      <span
        className={`absolute left-2 whitespace-nowrap rounded px-1.5 py-px font-bold uppercase tracking-wide text-white shadow-md ${badge} ${
          compact
            ? "-top-2 text-[0.8em]"
            : "-top-2.5 px-2 py-0.5 text-[0.9em]"
        }`}
      >
        {SKILL_BLOCK_LABEL[kind]}
      </span>
      <div className={`flex items-start justify-between gap-2 ${compact ? "mb-1" : "mb-1.5"}`}>
        <h4 className="min-w-0 flex-1 wrap-anywhere break-words text-[1.1em] font-bold leading-snug text-[#f5e6c8]">
          {title}
        </h4>
        {isActiveKind && cooldown && (
          <span
            className={`shrink-0 whitespace-nowrap rounded border border-[#5b8fd4]/40 bg-[#1a2a3f]/80 font-bold tabular-nums leading-none text-[#9ec5ff] ${
              compact ? "px-1 py-px text-[0.9em]" : "px-1.5 py-0.5 text-[1em]"
            }`}
            title="Active skill cooldown (turns at max level)"
          >
            CD {cooldown}
          </span>
        )}
      </div>
      {isActiveKind && voidSuperGravityTurns != null ? (
        <ActiveSkillVoidSuperGravityLine
          turns={voidSuperGravityTurns}
          compact={compact}
          className="!text-[1em]"
        />
      ) : null}
      {isActiveKind ? (
        <ActiveSkillDescText
          text={body}
          stageCooldowns={stageCooldowns}
          skillCdRange={stageCooldowns?.length ? cooldown : null}
          compact={compact}
          className="min-w-0 wrap-anywhere break-words whitespace-pre-wrap text-[1em] leading-snug text-[#e8dcc8]"
        />
      ) : (
        <LeaderSkillDescText
          text={body}
          className="min-w-0 wrap-anywhere break-words whitespace-pre-wrap text-[1em] leading-snug text-[#e8dcc8]"
        />
      )}
      {isActiveKind && vanishGrantedAwokenIds?.length ? (
        <ActiveSkillVanishAddLine
          ids={vanishGrantedAwokenIds}
          iconSize={compact ? 14 : 18}
        />
      ) : null}
    </section>
  );
}

export function MonsterDetailCard({
  row,
  evoActive = false,
  collabActive = false,
  onOpenEvo,
  onOpenCollab,
  changeTargetIds = [],
  onSelectChangeTarget,
  changeTargetLoadingId = null,
  revertTargetIds = [],
  compact = false,
  singleLineName = false,
  artSrc = null,
  iconSrc = null,
  showAttributes = false,
  framedIcon = false,
  hideUtilityLinks = false,
  copyImageButton = false,
  nameSub = null,
  statsMeta = null,
}: Props) {
  const cardRef = useRef<HTMLElement>(null);
  // Copied images show the full name even where the screen cuts it to one line.
  const [exportingImage, setExportingImage] = useState(false);
  const id = monsterRowId(row);
  const displayName = useMonsterNameTranslation().nameFor(row, "Unknown");
  const listedId = listedMonsterId(row);
  const statsMetaLine = formatStatsMeta(statsMeta);
  const regular = parseRegularAwakenings(row.awakenings);
  const hasSuperAwks =
    resolveSuperAwakeningIds(row.awakenings, row.super_awakenings).length > 0;
  const prefixedAwkIds = resolvePrefixedAwakeningIds(
    row.awakenings,
    row.super_awakenings,
    row.sync_awsid
  );
  const monsterTypeIds = parseMonsterTypeIds(row);
  const attributeIds = parseMonsterAttributeIds(row);
  const hasTypes = monsterTypeIds.length > 0;
  const hasAttributes = showAttributes && attributeIds.length > 0;
  const hasSuper = prefixedAwkIds.length > 0;
  const hasRegular = regular.length > 0;
  const hasAssistResonance =
    !hideUtilityLinks &&
    monsterHasAwakening(row, ASSIST_RESONANCE_AWAKENING_ID);
  const resonateSearchUrl = hasAssistResonance
    ? buildAssistResonanceSearchUrl(row)
    : null;
  const googleSearchUrl = hideUtilityLinks
    ? null
    : buildMonsterGoogleSearchUrl(row);
  const superLabel = hasSuperAwks ? "Super awakening" : "Sync awakening";

  const awkColumnRightOffset =
    (hasRegular ? PAD_AWAKENING.columnWidthPx : 0) +
    (hasSuper ? PAD_AWAKENING.columnWidthPx + PAD_AWAKENING.iconGapPx : 0) +
    12;
  const resonateButtonRight =
    (hasRegular ? PAD_AWAKENING.columnWidthPx : 0) +
    (hasSuper ? PAD_AWAKENING.columnWidthPx + PAD_AWAKENING.iconGapPx : 0) - 30;

  const rawActiveDesc = row.active_skill_desc_en?.trim() || "";
  const activeDesc = formatActiveSkillDesc(rawActiveDesc || "—");
  const leaderDesc = row.leader_skill_desc_en?.trim() || "—";
  const stageCooldowns = parseActiveSkillStageCooldowns(
    row.active_skill_stage_cooldowns
  );
  const perStageCd = hasEvoStageCooldowns(rawActiveDesc, stageCooldowns);
  // Always show overall min–max CD (same as normal cards), even for evo/stage skills.
  const activeCooldown = formatActiveSkillCooldown(
    row.active_skill_cooldown_min,
    row.active_skill_cooldown_max
  );

  const skillFit = useFitFontSize({
    minPx: compact ? PAD_SKILL_FIT.compactMinPx : PAD_SKILL_FIT.minPx,
    maxPx: compact ? PAD_SKILL_FIT.compactMaxPx : PAD_SKILL_FIT.maxPx,
    maxHeightPx: compact
      ? PAD_SKILL_FIT.compactMaxHeightPx
      : PAD_SKILL_FIT.maxHeightPx,
    resetKey: [
      compact,
      activeDesc,
      leaderDesc,
      row.active_skill_name_en,
      row.leader_skill_name_en,
      activeCooldown,
      row.active_skill_stage_cooldowns,
    ].join("|"),
  });

  return (
    <article
      ref={cardRef}
      className={`relative w-full overflow-hidden bg-black ${
        compact
          ? "rounded-lg border border-[#a8842f]/80"
          : "mx-auto max-w-[360px] rounded-xl border-2 border-[#a8842f] shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
      }`}
    >
      <header
        className={`relative z-10 border-b border-[#6b4f2a]/80 bg-[#2f2118]/90 ${
          compact ? "px-2 py-1" : "px-3 py-2"
        }`}
      >
        <div className="flex items-start gap-2">
          {compact &&
            (framedIcon ? (
              <FramedMonsterIcon
                monsterId={id}
                iconSrc={iconSrc}
                attributeIds={[
                  row.attribute_1_id,
                  row.attribute_2_id,
                  row.attribute_3_id,
                ]}
                sizePx={36}
              />
            ) : (
              <MonsterPortrait
                monsterId={id}
                alt=""
                variant="icon"
                src={iconSrc}
                className="h-9 w-9 shrink-0 rounded border border-[#8b6914]/60 object-cover"
              />
            ))}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p
                className={`font-medium text-[#c9b08a] ${compact ? "text-[9px]" : "text-[10px]"}`}
              >
                No.{id}
              </p>
              <StarRow count={row.rarity ?? 0} />
            </div>
            <div className="flex items-start gap-2">
              <h3
                title={displayName}
                className={`min-w-0 flex-1 font-bold leading-snug text-white ${
                  singleLineName && !exportingImage ? "truncate" : "wrap-anywhere break-words"
                } ${compact ? "text-xs" : "text-sm"}`}
              >
                {displayName}
              </h3>
              {copyImageButton && (
                <CopyImageButton targetRef={cardRef} onExportLayoutChange={setExportingImage} />
              )}
              {googleSearchUrl && (
                <LinkPillButton
                  href={googleSearchUrl}
                  className="shrink-0"
                  title="Search this monster on Google (パズドラ)"
                >
                  Google
                </LinkPillButton>
              )}
            </div>
            {nameSub && (
              <p
                lang="ja"
                className={`wrap-anywhere break-words font-medium leading-snug text-[#c9b08a] ${compact ? "text-[9px]" : "text-[10px]"}`}
              >
                {nameSub}
              </p>
            )}
          </div>
        </div>
      </header>

      <div className={`relative z-10 ${compact ? "" : "overflow-hidden"}`}>
        {!compact && (
          <>
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 z-0"
              style={{
                backgroundImage: `url(${cardBackground})`,
                backgroundRepeat: "no-repeat",
                backgroundPosition: `center ${PAD_CARD_VISUAL.bgAnchorY}%`,
                backgroundSize: "cover",
              }}
            />
            <MonsterPortrait
              monsterId={id}
              alt={displayName}
              src={artSrc}
              className="pointer-events-none absolute left-1/2 z-[1] max-w-none -translate-x-1/2 -translate-y-1/2 object-contain"
              style={{
                top: `${PAD_CARD_VISUAL.artAnchorY}%`,
                width: `${PAD_CARD_VISUAL.artWidthPct}%`,
              }}
            />
          </>
        )}
        <div
          className={`relative z-10 ${compact ? "flex flex-col gap-1 px-1 py-1" : "flex"}`}
          style={
            compact ? undefined : { minHeight: PAD_AWAKENING.artAreaMinHeightPx }
          }
        >
          <div
            className={`flex min-w-0 flex-col items-start gap-1 ${
              compact ? "w-full" : "min-w-0 flex-1 px-1 pt-1.5"
            }`}
          >
            {hasAttributes && (
              <MonsterCardIconGroup
                variant="type"
                aria-label={`Attributes: ${attributeIds.join(", ")}`}
              >
                <MonsterAttributeStrip attributeIds={attributeIds} bare />
              </MonsterCardIconGroup>
            )}
            {hasTypes && (
              <MonsterCardIconGroup
                variant="type"
                aria-label={`Types: ${monsterTypeIds.join(", ")}`}
              >
                <MonsterTypeStrip typeIds={monsterTypeIds} bare />
              </MonsterCardIconGroup>
            )}
            {changeTargetIds.length > 0 && onSelectChangeTarget && (
              <MonsterChangeTargetStrip
                targetIds={changeTargetIds}
                onSelectTarget={onSelectChangeTarget}
                loadingId={changeTargetLoadingId}
              />
            )}
            {revertTargetIds.length > 0 && onSelectChangeTarget && (
              <MonsterChangeTargetStrip
                label="Revert"
                targetIds={revertTargetIds}
                onSelectTarget={onSelectChangeTarget}
                loadingId={changeTargetLoadingId}
              />
            )}
            {compact && (onOpenEvo || onOpenCollab || resonateSearchUrl) && (
              <div className="flex flex-wrap items-center gap-1">
                {onOpenEvo && (
                  <RelationToggleButton
                    label="Evolution"
                    active={evoActive}
                    onClick={onOpenEvo}
                  />
                )}
                {onOpenCollab && (
                  <RelationToggleButton
                    label="Group"
                    active={collabActive}
                    onClick={onOpenCollab}
                  />
                )}
                {resonateSearchUrl && (
                  <LinkPillButton
                    href={resonateSearchUrl}
                    title="Search assist equipment (awk 49) matching primary attribute and type"
                  >
                    Resonate
                  </LinkPillButton>
                )}
              </div>
            )}
          </div>

          {compact ? (
            (hasSuper || hasRegular) && (
              <div className="flex w-full min-w-0 flex-col gap-0.5 pb-0.5">
                {hasSuper && (
                  <div className="min-w-0 overflow-x-auto">
                    <div
                      className="flex w-max flex-row items-center rounded-md border border-[#6b8f3c]/80 bg-[#2a3d18]/90 p-0.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]"
                      style={{ gap: PAD_AWAKENING.iconGapPx }}
                      aria-label={superLabel}
                    >
                      <SuperAwakeningStrip
                        ids={prefixedAwkIds}
                        bare
                        size={COMPACT_AWAKENING_ICON_SIZE}
                        prefixTitle={superLabel}
                        iconTitle={(id) => `${superLabel} #${id}`}
                      />
                    </div>
                  </div>
                )}
                {hasRegular && (
                  <div className="min-w-0 overflow-x-auto">
                    <div
                      className="flex w-max flex-row items-center rounded-md border border-[#6b8f3c]/80 bg-[#2a3d18]/90 p-0.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]"
                      style={{ gap: PAD_AWAKENING.iconGapPx }}
                      aria-label="Awakenings"
                    >
                      <AwakeningIconList
                        ids={regular}
                        layout="row"
                        bare
                        size={COMPACT_AWAKENING_ICON_SIZE}
                      />
                    </div>
                  </div>
                )}
              </div>
            )
          ) : (
            (hasSuper || hasRegular) && (
              <div
                className="flex shrink-0 flex-row items-start py-1.5 pr-1"
                style={{ gap: PAD_AWAKENING.iconGapPx }}
              >
                {hasSuper && (
                  <MonsterCardIconGroup variant="super" aria-label={superLabel}>
                    <SuperAwakeningStrip
                      ids={prefixedAwkIds}
                      bare
                      prefixTitle={superLabel}
                      iconTitle={(id) => `${superLabel} #${id}`}
                    />
                  </MonsterCardIconGroup>
                )}
                {hasRegular && (
                  <MonsterCardIconGroup
                    variant="regular"
                    layout="column"
                    style={{ width: PAD_AWAKENING.columnWidthPx }}
                    aria-label="Awakenings"
                  >
                    <AwakeningIconList ids={regular} layout="column" bare />
                  </MonsterCardIconGroup>
                )}
              </div>
            )
          )}
          {!compact && (onOpenEvo || onOpenCollab) && (
            <div
              className="absolute bottom-1.5 left-1 z-20 flex items-center gap-1"
              style={{
                right: hasRegular || hasSuper ? awkColumnRightOffset : undefined,
              }}
            >
              {onOpenEvo && (
                <RelationToggleButton
                  label="Evolution"
                  active={evoActive}
                  onClick={onOpenEvo}
                />
              )}
              {onOpenCollab && (
                <RelationToggleButton
                  label="Group"
                  active={collabActive}
                  onClick={onOpenCollab}
                />
              )}
            </div>
          )}
          {!compact && resonateSearchUrl && (
            <LinkPillButton
              href={resonateSearchUrl}
              className="absolute bottom-1.5 z-20"
              style={{ right: resonateButtonRight }}
              title="Search assist equipment (awk 49) matching primary attribute and type"
            >
              Resonate
            </LinkPillButton>
          )}
        </div>
      </div>

      <div
        className={`relative z-10 rounded-md border border-[#8b6914]/80 bg-[#241a12]/95 shadow-inner ${
          compact ? "mx-1.5 px-1.5 py-1" : "mx-2 -mt-1 px-2 py-2"
        }`}
      >
        <div className="flex items-center gap-2">
          {!compact &&
            (framedIcon ? (
              <FramedMonsterIcon
                monsterId={id}
                iconSrc={iconSrc}
                attributeIds={[
                  row.attribute_1_id,
                  row.attribute_2_id,
                  row.attribute_3_id,
                ]}
                sizePx={44}
              />
            ) : (
              <MonsterPortrait
                monsterId={id}
                alt=""
                variant="icon"
                src={iconSrc}
                className="h-11 w-11 shrink-0 rounded border border-[#8b6914]/60 object-cover"
              />
            ))}
          <div className={`min-w-0 flex-1 ${compact ? "space-y-0.5" : "space-y-1"}`}>
            <StatRow label="HP" value={row.hp_max} compact={compact} extra={plusText(statsMeta?.plusHp)} />
            <StatRow label="ATK" value={row.atk_max} compact={compact} extra={plusText(statsMeta?.plusAtk)} />
            <StatRow label="RCV" value={row.rcv_max} compact={compact} extra={plusText(statsMeta?.plusRcv)} />
            {statsMetaLine && (
              <p className={`font-bold tabular-nums leading-none text-[#7fe3c9] ${compact ? "text-[9px]" : "text-[10px]"}`}>
                {statsMetaLine}
              </p>
            )}
          </div>
          {listedId.region !== "none" && (
            <div className="shrink-0 rounded border border-[#3d2e1f] bg-black/50 px-1.5 py-1 text-center">
              <p className="text-[9px] text-[#c9b08a]">
                {listedId.region === "jp" ? "JP#" : "NA#"}
              </p>
              <p className="text-[11px] font-bold tabular-nums text-white">
                {listedId.value}
              </p>
            </div>
          )}
        </div>
      </div>

      <div
        ref={skillFit.ref}
        className={`relative z-10 space-y-0 ${compact ? "px-1.5 pb-2 pt-0.5" : "px-2 pb-3 pt-1"}`}
        style={{ fontSize: skillFit.fontPx }}
      >
        <SkillBlock
          kind="active"
          title={row.active_skill_name_en?.trim() || "—"}
          body={activeDesc}
          cooldown={activeCooldown}
          stageCooldowns={perStageCd ? stageCooldowns : null}
          vanishGrantedAwokenIds={row.vanish_granted_awoken_ids}
          voidSuperGravityTurns={row.void_super_gravity_turns}
          compact={compact}
        />
        <SkillBlock
          kind="leader"
          title={row.leader_skill_name_en?.trim() || "—"}
          body={leaderDesc}
          compact={compact}
        />
      </div>
    </article>
  );
}
