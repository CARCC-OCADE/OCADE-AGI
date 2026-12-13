import { cn } from "../lib/cn";

/** The OCADE mark, optionally with its wordmark. Reconstructed from `_ssr/BrandMark-iQxLvrih.mjs`. */
export function BrandMark({ className, showWordmark = false }: { className?: string; showWordmark?: boolean }) {
  return (
    <span role="img" className={cn("inline-flex items-center gap-2.5", className)} aria-label="OCADE by CARCC">
      <img
        src="/icons/ocade-192.png"
        alt=""
        width={28}
        height={28}
        className="h-7 w-7 shrink-0 rounded-md object-cover"
        decoding="async"
      />
      {showWordmark ? (
        <span className="text-[13px] font-semibold uppercase tracking-[0.2em] text-foreground">OCADE</span>
      ) : null}
    </span>
  );
}
