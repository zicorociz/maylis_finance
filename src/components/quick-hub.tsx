import { ArrowRight, Plus } from "lucide-react";
import { Money } from "@/lib/privacy";

type QuickHubProps = {
  firstName: string;
  totalMoney: number | undefined;
  status: "loading" | "error" | "ready";
  onAddEntry: () => void;
  onOpenDashboard: () => void;
};

// Shared Neo-Brutalism "press" behaviour for the two large, thumb-friendly buttons.
const PRESS =
  "w-full cursor-pointer rounded-2xl border-2 border-black p-6 text-left shadow-[6px_6px_0px_0px_#000000] transition-all hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[3px_3px_0px_0px_#000000] active:translate-x-[4px] active:translate-y-[4px] active:shadow-none";

export function QuickHub({
  firstName,
  totalMoney,
  status,
  onAddEntry,
  onOpenDashboard,
}: QuickHubProps) {
  return (
    <section aria-labelledby="quick-hub-title" className="mx-auto w-full max-w-xl">
      <p className="eyebrow">MENU CEPAT</p>
      <h1 id="quick-hub-title" className="page-title mt-2">
        Halo, {firstName}.
      </h1>
      <p className="mt-2 text-sm font-medium text-[#222222]">Mau ngapain hari ini?</p>

      <div className="mt-6 grid gap-5">
        <button
          type="button"
          onClick={onAddEntry}
          data-testid="hub-add-entry"
          className={`${PRESS} bg-[#2B70FA] text-white`}
        >
          <span className="flex size-14 items-center justify-center rounded-xl border-2 border-black bg-white text-[#111111] shadow-[3px_3px_0px_0px_#000000]">
            <Plus size={30} strokeWidth={3} aria-hidden="true" />
          </span>
          <span className="mt-4 block text-2xl font-extrabold tracking-tight">Isi Data Baru</span>
          <span className="mt-1 block text-sm font-medium">
            Catat pemasukan, pengeluaran, atau transfer sekarang
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenDashboard}
          data-testid="hub-open-dashboard"
          className={`${PRESS} bg-white text-[#111111]`}
        >
          <span className="eyebrow block">TOTAL UANG KAMU SAAT INI</span>
          <span
            data-testid="hub-total-money"
            aria-busy={status === "loading"}
            className="mt-2 block break-words text-3xl font-extrabold text-[#111111] sm:text-4xl"
          >
            {status === "ready" && totalMoney !== undefined ? (
              <Money value={totalMoney} />
            ) : status === "error" ? (
              <span className="text-base font-semibold">Total belum bisa dimuat</span>
            ) : (
              <span className="text-base font-semibold">Memuat total…</span>
            )}
          </span>
          <span className="mt-4 inline-flex items-center gap-2 rounded-xl border-2 border-black bg-[#8B46CE] px-4 py-2 font-semibold text-white shadow-[3px_3px_0px_0px_#000000]">
            Buka Rincian Dashboard
            <ArrowRight size={16} aria-hidden="true" />
          </span>
        </button>
      </div>
    </section>
  );
}
