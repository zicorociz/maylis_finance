import { AlertTriangle, CheckCircle2, CircleHelp, TrendingUp } from "lucide-react";
import type { ReadinessStatus } from "@/lib/readiness";

/** Status is always shown as an icon plus words, never by colour alone. */
export const STATUS_STYLE: Record<
  ReadinessStatus,
  { icon: typeof CheckCircle2; className: string }
> = {
  unknown: { icon: CircleHelp, className: "bg-white text-[#111111]" },
  not_ready: { icon: AlertTriangle, className: "bg-[#FFC83D] text-[#111111]" },
  start_small: { icon: TrendingUp, className: "bg-[#8B46CE] text-white" },
  ready: { icon: CheckCircle2, className: "bg-[#2B70FA] text-white" },
};
