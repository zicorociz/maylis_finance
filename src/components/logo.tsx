import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
export function Logo({
  className,
  withWordmark = true,
  to = "/",
}: {
  className?: string;
  withWordmark?: boolean;
  to?: "/" | "/app";
}) {
  return (
    <Link
      to={to}
      className={cn("inline-flex shrink-0 items-center gap-2.5", className)}
      aria-label="Maylis Finance home"
    >
      <span className="brand-mark">
        <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path
            d="M7 23V10c5 0 8 4 9 8 1-4 4-8 9-8v13"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M16 8v3" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      </span>
      {withWordmark && (
        <span className="brand-name">
          maylis<span>finance</span>
        </span>
      )}
    </Link>
  );
}
