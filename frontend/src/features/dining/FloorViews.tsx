import { KeyRound, Plus } from "lucide-react";
import { OpenedAt } from "@/components/order-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { billingMessages } from "@/features/billing/messages";
import { formatMoney } from "@/lib/format";
import { staffMessages } from "@/lib/staff-messages";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import type { CodeResult, FloorTable } from "./api";
import { diningMessages } from "./messages";
import { tableSessionStatus } from "./state";

// A dining table is a white card with its waiting dishes and amount; a free one is only an outline,
// which opens on tap. Keep suffixes visible: "Terrazza 1" and "Terrazza 2" must be distinguishable
// before tapping the tile. Short table numbers stay large.
export function TableTile({
  table,
  now,
  selected,
  disabled,
  onSelect,
}: {
  table: FloorTable;
  now: number;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const language = useStaffLanguage();
  const m = diningMessages[language];
  const b = billingMessages[language];
  const c = staffMessages[language];
  const session = table.session;
  const status = session ? tableSessionStatus(session) : null;
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={session ? selected : undefined}
      aria-description={session ? m.tileOccupied : table.isEnabled ? m.tapToOpen : undefined}
      title={table.tableLabel}
      onClick={onSelect}
      className={cn(
        "surface surface-action @container/tile flex min-h-32 min-w-0 flex-col justify-between gap-2 px-2 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-75 @md:p-3.5",
        !session && "border-foreground/15 bg-transparent text-muted-foreground shadow-none",
        !session && !table.isEnabled && "border-dashed bg-muted",
        selected && "ring-2 ring-primary",
      )}
    >
      <span className="block w-full space-y-1.5">
        <span
          className={cn(
            "block leading-tight font-bold wrap-anywhere",
            table.tableLabel.length > 5 ? "text-base @md:text-lg" : "text-2xl",
          )}
        >
          {table.tableLabel}
        </span>
        {session && status && (
          <Badge
            variant={status === "waiting" ? "warning" : status === "ready" ? "success" : "outline"}
            className={cn(
              "h-auto min-h-6 max-w-full px-1.5 whitespace-normal tabular-nums @md:px-2.5",
              (status === "waiting" || status === "ready") && "font-semibold",
            )}
          >
            {status === "waiting"
              ? `${m.waiting} ${session.newItemCount}`
              : status === "ready"
                ? c.readyBills
                : status === "empty"
                  ? b.empty
                  : b.cancelled}
          </Badge>
        )}
      </span>
      {session ? (
        <span className="block w-full wrap-anywhere">
          <span className="block text-sm font-semibold tabular-nums @min-[5.25rem]/tile:text-base @min-[6rem]/tile:text-lg">
            {formatMoney(session.totalAmountCents, language)}
          </span>
          <OpenedAt at={session.openedAt} now={now} tableSummary={m.openedAt} />
        </span>
      ) : (
        <span className="flex w-full flex-wrap items-center justify-between gap-1 text-sm">
          {table.isEnabled ? m.freeShort : m.disabled}
          {table.isEnabled && <Plus aria-hidden="true" className="size-4 shrink-0" />}
        </span>
      )}
    </button>
  );
}

// The visit's join code, shown on request to tell the guests of this table.
export function JoinCode({
  sessionId,
  code,
  disabled,
  viewCode,
}: {
  sessionId: string;
  code: CodeResult | null;
  disabled: boolean;
  viewCode: () => void;
}) {
  const m = diningMessages[useStaffLanguage()];
  if (code?.sessionId !== sessionId)
    return (
      <Button variant="outline" className="w-full" disabled={disabled} onClick={viewCode}>
        <KeyRound />
        {m.showCode}
      </Button>
    );
  return (
    <div className="space-y-2 rounded-2xl bg-accent p-4">
      <label htmlFor="staff-join-code" className="text-sm font-medium">
        {m.codeLabel}
      </label>
      <Input
        id="staff-join-code"
        readOnly
        value={code.joinCode}
        className="h-16 bg-card pl-[0.5em] text-center font-mono text-4xl font-semibold tracking-[0.5em] md:text-4xl"
        onFocus={(e) => e.target.select()}
      />
    </div>
  );
}
