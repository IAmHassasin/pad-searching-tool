const TABS = [
  { href: "/event", label: "Announcements" },
  { href: "/egg-machines", label: "Egg Machines" },
] as const;

export type EventsTab = (typeof TABS)[number]["href"];

/** Switches between the two sections of the Events tool (one page per section). */
export function EventsTabs({ active }: { active: EventsTab }) {
  return (
    <nav aria-label="Events sections" className="flex flex-wrap gap-1.5">
      {TABS.map((tab) => {
        const on = tab.href === active;
        return (
          <a
            key={tab.href}
            href={tab.href}
            aria-current={on ? "page" : undefined}
            className={`ds-pill pressable min-h-9 px-3 text-xs font-semibold ${
              on ? "ds-pill-active" : ""
            }`}
          >
            {tab.label}
          </a>
        );
      })}
    </nav>
  );
}
