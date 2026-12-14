import type { CSSProperties } from "react";
import {
  awakeningSpriteImageUrl,
  awakeningSpriteManifest,
} from "./awakening-sprite";
import skillHasteIconUrl from "../assets/pad/effect-filters/skill-haste.png";
import removeBarrierIconUrl from "../assets/pad/effect-filters/remove-barrier.png";
import nailOrbSkyfallIconUrl from "../assets/pad/effect-filters/nail-orb-skyfall.png";
import orbEnhancementIconUrl from "../assets/pad/effect-filters/orb-enhancement.png";
import leaderSwapIconUrl from "../assets/pad/effect-filters/leader-swap.png";
import {
  EFFECT_FILTER_ICON_ROW_BY_LABEL,
  hasOwnKey,
  type EffectFilterStandaloneIconId,
} from "./effect-filter-icons";

/** Effect filter icons in sprite.webp: x 763–797, 34×34px, 2px vertical gap. */
export const EFFECT_FILTER_SPRITE_X = 763;
export const EFFECT_FILTER_TILE_WIDTH = 34;
export const EFFECT_FILTER_TILE_HEIGHT = 34;
export const EFFECT_FILTER_GAP_Y = 2;

const EFFECT_FILTER_STRIDE_Y =
  EFFECT_FILTER_TILE_HEIGHT + EFFECT_FILTER_GAP_Y;

/** Standalone PNG of each icon id that is not in sprite.webp. */
const STANDALONE_IMAGE_BY_ICON_ID: Record<EffectFilterStandaloneIconId, string> =
  {
    "Skill Haste": skillHasteIconUrl,
    "Remove Barrier": removeBarrierIconUrl,
    "Nail Orb Skyfall": nailOrbSkyfallIconUrl,
    "Orb Enhancement": orbEnhancementIconUrl,
    "Leader Swap": leaderSwapIconUrl,
  };

/** Sprite row of an icon id; null for standalone images and unknown ids. */
export function getEffectFilterIconRow(iconId: string): number | null {
  return hasOwnKey(EFFECT_FILTER_ICON_ROW_BY_LABEL, iconId)
    ? EFFECT_FILTER_ICON_ROW_BY_LABEL[iconId]
    : null;
}

export function getEffectFilterStandaloneImage(iconId: string): string | null {
  return hasOwnKey(STANDALONE_IMAGE_BY_ICON_ID, iconId)
    ? STANDALONE_IMAGE_BY_ICON_ID[iconId as EffectFilterStandaloneIconId]
    : null;
}

export function effectFilterSpriteStyle(
  row: number,
  displayWidth?: number
): CSSProperties {
  const m = awakeningSpriteManifest;
  const scale =
    (displayWidth ?? EFFECT_FILTER_TILE_WIDTH) / EFFECT_FILTER_TILE_WIDTH;
  const x = -EFFECT_FILTER_SPRITE_X;
  const y = -(row * EFFECT_FILTER_STRIDE_Y);

  return {
    width: EFFECT_FILTER_TILE_WIDTH * scale,
    height: EFFECT_FILTER_TILE_HEIGHT * scale,
    backgroundImage: `url(${awakeningSpriteImageUrl})`,
    backgroundRepeat: "no-repeat",
    backgroundSize: `${m.spriteWidth * scale}px ${m.spriteHeight * scale}px`,
    backgroundPosition: `${x * scale}px ${y * scale}px`,
  };
}
