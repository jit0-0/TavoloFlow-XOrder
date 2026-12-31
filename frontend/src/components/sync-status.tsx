import { formatTime, formatDateMinute } from "@/lib/format";
import { staffMessages } from "@/lib/staff-messages";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";

// When a live page last read the server, beside its title. The dot is green while the page is current,
// amber for a partial read and red when all updates have stopped.
export function SyncStatus({
  receivedAt,
  stalled,
  partial = false,
  updatedLabel,
}: {
  receivedAt?: number;
  stalled: boolean;
  partial?: boolean;
  updatedLabel?: (time: string) => string;
}) {
  const language = useStaffLanguage();
  const c = staffMessages[language];
  const time = receivedAt ? (stalled ? formatDateMinute : formatTime)(receivedAt, language) : null;
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
      <span
        aria-hidden="true"
        className={cn(
          "size-2 shrink-0 rounded-full",
          stalled
            ? "bg-destructive"
            : partial
              ? "bg-warning"
              : time
                ? "bg-success"
                : "bg-muted-foreground/40",
        )}
      />
      {time && !partial && (
        <span aria-hidden="true" className="sm:hidden">
          {time}
        </span>
      )}
      <span
        className={cn(
          time && !partial && "sr-only sm:not-sr-only",
          partial && "font-semibold text-warning-soft-foreground",
        )}
      >
        {partial
          ? c.partialSync
          : time
            ? stalled
              ? c.lastSync(time)
              : (updatedLabel ?? c.synced)(time)
            : c.notSynced}
      </span>
    </p>
  );
}
