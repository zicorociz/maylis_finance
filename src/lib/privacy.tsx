import { createContext, useContext, useState, type ReactNode } from "react";
import { formatIDR, formatSignedIDR } from "./money";
const PrivacyContext = createContext({ hidden: false, toggle: () => {} });
export function PrivacyProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const key = "maylis.privacy." + userId;
  const [hidden, setHidden] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  function toggle() {
    setHidden((previous) => {
      const next = !previous;
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        /* display preference only */
      }
      return next;
    });
  }
  return <PrivacyContext.Provider value={{ hidden, toggle }}>{children}</PrivacyContext.Provider>;
}
export function usePrivacy() {
  return useContext(PrivacyContext);
}
export function Money({
  value,
  signed = false,
  className = "",
}: {
  value: number | string | null | undefined;
  signed?: boolean;
  className?: string;
}) {
  const { hidden } = usePrivacy();
  const text = hidden
    ? "••••••"
    : signed && typeof value === "number"
      ? formatSignedIDR(value)
      : formatIDR(value);
  // The first figure is just there; one that changes afterwards slides in, so it is noticed.
  const [first] = useState(text);
  const [moved, setMoved] = useState(false);
  if (!moved && text !== first) setMoved(true);
  return (
    <span className={"tabular-nums " + className} aria-label={hidden ? "Amount hidden" : undefined}>
      <span key={text} className={moved ? "value-changed" : undefined}>
        {text}
      </span>
    </span>
  );
}
