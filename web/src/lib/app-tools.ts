import { pstLogoUrl } from "./pst-brand";

export type AppTool = {
  href: string;
  label: string;
  description: string;
  /** Emoji or short glyph for the launcher tile */
  icon?: string;
  /** Brand image (overrides icon when set) */
  imageUrl?: string;
  /** Kept out of the nav for now; the route itself still works. */
  hidden?: boolean;
  /** Other paths that belong to this tool (it is highlighted there too). */
  alsoActiveOn?: string[];
};

const ALL_APP_TOOLS: AppTool[] = [
  {
    href: "/",
    label: "Search",
    description: "Monster & skill filters",
    imageUrl: pstLogoUrl,
  },
  {
    href: "/team-build",
    label: "Team",
    description: "Team build & raw stats",
    icon: "🛡",
  },
  {
    href: "/tier-maker",
    label: "Tier Maker",
    description: "Tier tables with cards & effects",
    icon: "🏆",
  },
  {
    href: "/one-touch",
    label: "One-touch",
    description: "Floor guides & awakenings",
    icon: "👆",
    hidden: true,
  },
  {
    href: "/custom-card",
    label: "Custom",
    description: "Build a custom monster card",
    icon: "🎨",
  },
  {
    href: "/translate",
    label: "Translate",
    description: "JP detail screenshot → English card",
    icon: "🈯",
  },
  {
    href: "/dungeon-details",
    label: "Dungeons",
    description: "AppMedia floor tables",
    icon: "🏰",
  },
  {
    href: "/event",
    label: "Events",
    description: "Announcements & egg machines",
    icon: "📰",
    alsoActiveOn: ["/egg-machines"],
  },
];

/** Tools shown in the nav ribbon and the mobile bottom nav. */
export const APP_TOOLS: AppTool[] = ALL_APP_TOOLS.filter((tool) => !tool.hidden);

export function currentAppPath(): string {
  return window.location.pathname.replace(/\/+$/, "") || "/";
}

export function isAppToolActive(toolHref: string, current = currentAppPath()): boolean {
  if (toolHref === "/") return current === "/";
  const extra = ALL_APP_TOOLS.find((tool) => tool.href === toolHref)?.alsoActiveOn ?? [];
  return [toolHref, ...extra].some(
    (path) => current === path || current.startsWith(`${path}/`)
  );
}
