import { forwardRef, useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { parseAmount } from "@/lib/money";
type Props = {
  id?: string;
  value: number;
  onValueChange: (value: number) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  allowNegative?: boolean;
};
export const CurrencyInput = forwardRef<HTMLInputElement, Props>(function CurrencyInput(
  { id, value, onValueChange, placeholder = "0.00", className, disabled, allowNegative = false },
  ref,
) {
  const [raw, setRaw] = useState(Number.isFinite(value) && value !== 0 ? String(value) : "");
  const [error, setError] = useState(false);
  const { t } = useLanguage();
  const hintId = useId();
  useEffect(() => {
    if (Number.isFinite(value)) {
      setRaw((current) => {
        try {
          if (parseAmount(current, allowNegative) === value) return current;
        } catch {
          /* external reset */
        }
        return value === 0 ? "" : String(value);
      });
      setError(false);
    }
  }, [value, allowNegative]);
  return (
    <div>
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          Rp
        </span>
        <Input
          id={id}
          ref={ref}
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled}
          className={cn("h-12 pl-11 text-lg tabular-nums", className)}
          placeholder={placeholder}
          value={raw}
          aria-invalid={error}
          aria-describedby={hintId}
          onChange={(e) => {
            const text = e.target.value;
            setRaw(text);
            if (text === "") {
              setError(false);
              onValueChange(0);
              return;
            }
            try {
              onValueChange(parseAmount(text, allowNegative));
              setError(false);
            } catch {
              onValueChange(NaN);
              setError(true);
            }
          }}
        />
      </div>
      <p
        id={hintId}
        className={cn("mt-1.5 text-xs", error ? "text-destructive" : "text-muted-foreground")}
      >
        {error ? t("currencyError") : t("currencyHint")}
      </p>
    </div>
  );
});
