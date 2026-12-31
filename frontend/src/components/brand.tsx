import { PRODUCT_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function BrandMark({ caption, className }: { caption?: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#20232B]">
        <svg viewBox="0 0 40 40" role="img" aria-label="OORDERING" className="size-8">
          <circle cx="20" cy="20" r="14" fill="none" stroke="#F45A1B" strokeWidth="4.5" />
          <circle cx="20" cy="20" r="7.2" fill="none" stroke="#F45A1B" strokeWidth="2.5" />
          <path d="M8.5 10.5 5.8 7.8M31.5 29.5l2.7 2.7" stroke="#F45A1B" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block font-display text-xl font-semibold tracking-tight">{PRODUCT_NAME}</span>
        {caption && <span className="block text-xs text-muted-foreground">{caption}</span>}
      </span>
    </div>
  );
}
