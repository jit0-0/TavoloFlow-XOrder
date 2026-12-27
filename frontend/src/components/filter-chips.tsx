import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { categoryFade, centerCategory } from "@/lib/category-scroll";
import { cn } from "@/lib/utils";

type FilterChip = { value: string; label: string; lang?: string; count?: number };

// A single-choice filter. Phones swipe one row sideways instead of wrapping into several rows;
// wide screens wrap it.
export function FilterChips({
  label,
  items,
  value,
  onChange,
  centerSelection = false,
}: {
  label: string;
  items: FilterChip[];
  value: string;
  onChange: (value: string) => void;
  centerSelection?: boolean;
}) {
  const viewport = useRef<HTMLElement>(null);
  const [fade, setFade] = useState<ReturnType<typeof categoryFade>>("none");

  useLayoutEffect(() => {
    const rail = viewport.current;
    if (!centerSelection || !rail) return;
    const measure = () => {
      centerCategory(rail, false);
      setFade(categoryFade(rail));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [centerSelection]);

  // A refresh can change the counts or the list. Only a new selection should move the row
  // while someone is browsing other categories.
  useLayoutEffect(() => {
    if (centerSelection && viewport.current) centerCategory(viewport.current, true);
  }, [centerSelection, value]);
  useLayoutEffect(() => {
    if (centerSelection && viewport.current) setFade(categoryFade(viewport.current));
  }, [centerSelection, items]);

  return (
    <nav
      ref={viewport}
      aria-label={label}
      onScroll={centerSelection ? (event) => setFade(categoryFade(event.currentTarget)) : undefined}
      className={cn(
        "flex gap-0.5 overflow-x-auto py-1 scrollbar-none lg:flex-wrap lg:overflow-visible [&::-webkit-scrollbar]:hidden",
        centerSelection && "has-focus-visible:mask-none",
        centerSelection &&
          (fade === "right" || fade === "both") &&
          "max-lg:mask-r-from-[calc(100%-20px)]",
        centerSelection &&
          (fade === "left" || fade === "both") &&
          "max-lg:mask-l-from-[calc(100%-20px)]",
      )}
    >
      {items.map((item) => {
        const pressed = item.value === value;
        return (
          <Button
            key={item.value}
            variant={pressed ? "default" : "ghost"}
            aria-pressed={pressed}
            lang={item.lang}
            className={cn(
              "rounded-full",
              // Keep a centred chip clear of the 20px fade on each side.
              centerSelection && "focus-visible:ring-inset max-lg:max-w-[calc(100%-40px)]",
              item.count !== undefined && "gap-1",
              !pressed && "text-muted-foreground",
            )}
            onClick={() => {
              if (centerSelection && pressed && viewport.current)
                centerCategory(viewport.current, true);
              onChange(item.value);
            }}
          >
            <span className="max-w-56 truncate">{item.label}</span>
            {item.count !== undefined && <span className="shrink-0">({item.count})</span>}
          </Button>
        );
      })}
    </nav>
  );
}
