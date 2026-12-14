import type { CSSProperties } from "react";
import {
  effectFilterBadgeSize,
  resolveEffectFilterIcon,
  type EffectFilterChipRef,
  type EffectFilterIconBadge,
} from "../lib/effect-filter-icons";
import {
  EFFECT_FILTER_TILE_WIDTH,
  effectFilterSpriteStyle,
  getEffectFilterIconRow,
  getEffectFilterStandaloneImage,
} from "../lib/effect-filter-sprite";

export type EffectFilterSpriteIconProps = {
  label: string;
  /** The chip this icon stands for. Found by key, so a reworded label keeps its icon. */
  chip?: EffectFilterChipRef;
  size?: number;
  title?: string;
  className?: string;
};

const frameClass =
  "shrink-0 rounded-sm border border-[var(--color-border)]/60 bg-[#0d1117]";

export function EffectFilterSpriteIcon({
  label,
  chip,
  size = EFFECT_FILTER_TILE_WIDTH,
  title,
  className = "",
}: EffectFilterSpriteIconProps) {
  const icon = resolveEffectFilterIcon(label, chip);
  if (icon === null) return null;

  const tooltip = title ?? label;
  const badge = icon.badge && <IconBadge badge={icon.badge} iconSize={size} />;

  const standaloneUrl = getEffectFilterStandaloneImage(icon.iconId);
  if (standaloneUrl !== null) {
    const image = (
      <img
        src={standaloneUrl}
        alt={label}
        title={tooltip}
        className={`${frameClass} object-contain ${badge ? "" : className}`}
        style={{ width: size, height: size }}
      />
    );
    if (!badge) return image;
    return (
      <span
        title={tooltip}
        className={`relative inline-block shrink-0 ${className}`}
        style={{ width: size, height: size }}
      >
        {image}
        {badge}
      </span>
    );
  }

  const row = getEffectFilterIconRow(icon.iconId);
  if (row === null) return null;
  const style: CSSProperties = effectFilterSpriteStyle(row, size);

  return (
    <span
      role="img"
      aria-label={label}
      title={tooltip}
      className={`inline-block ${badge ? "relative" : ""} ${frameClass} ${className}`}
      style={style}
    >
      {badge}
    </span>
  );
}

const BADGE_TONE_CLASS: Record<EffectFilterIconBadge["tone"], string> = {
  ally: "bg-sky-600",
  enemy: "bg-red-600",
};

/** Corner letter on icons shared by more than one chip. */
function IconBadge({
  badge,
  iconSize,
}: {
  badge: EffectFilterIconBadge;
  iconSize: number;
}) {
  const { side, fontSize } = effectFilterBadgeSize(iconSize);
  return (
    <span
      aria-hidden
      className={`absolute bottom-0 right-0 flex items-center justify-center rounded-tl-sm font-bold leading-none text-white ${BADGE_TONE_CLASS[badge.tone]}`}
      style={{ width: side, height: side, fontSize }}
    >
      {badge.text}
    </span>
  );
}
