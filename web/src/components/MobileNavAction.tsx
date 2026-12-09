import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

/**
 * Page-specific button shown in MobileBottomNav (e.g. the search page's
 * skill filter sheet). The nav lives in MobileShell, outside every page, so
 * a page registers its action through this context instead of props.
 */
export type MobileNavAction = {
  label: string;
  /** Accessible name; defaults to `label`. */
  ariaLabel?: string;
  /** Badge count; hidden when 0. */
  badge: number;
  /** The dialog this action opens is currently open. */
  expanded: boolean;
  /** Must keep a stable identity (e.g. a module-level element). */
  icon: ReactNode;
  onClick: () => void;
};

const ActionContext = createContext<MobileNavAction | null>(null);
const SetActionContext = createContext<
  ((action: MobileNavAction | null) => void) | null
>(null);

/**
 * Holds the registered action. Two contexts so registering pages (which only
 * read the setter) do not re-render when the action itself changes.
 */
export function MobileNavActionProvider({ children }: { children: ReactNode }) {
  const [action, setAction] = useState<MobileNavAction | null>(null);
  return (
    <SetActionContext.Provider value={setAction}>
      <ActionContext.Provider value={action}>{children}</ActionContext.Provider>
    </SetActionContext.Provider>
  );
}

/** Action to render in the bottom nav, if the current page registered one. */
export function useMobileNavActionValue(): MobileNavAction | null {
  return useContext(ActionContext);
}

/**
 * Registers `action` in the bottom nav while the caller is mounted. Outside a
 * MobileNavActionProvider (desktop) this is a no-op.
 */
export function useMobileNavAction(action: MobileNavAction): void {
  const setAction = useContext(SetActionContext);
  // Callers pass a fresh arrow each render; read the latest through a ref so
  // the registration only changes when the visible fields do.
  const onClickRef = useRef(action.onClick);
  onClickRef.current = action.onClick;
  const { label, ariaLabel, badge, expanded, icon } = action;

  useEffect(() => {
    if (!setAction) return;
    setAction({
      label,
      ariaLabel,
      badge,
      expanded,
      icon,
      onClick: () => onClickRef.current(),
    });
  }, [setAction, label, ariaLabel, badge, expanded, icon]);

  useEffect(() => {
    if (!setAction) return;
    return () => setAction(null);
  }, [setAction]);
}
