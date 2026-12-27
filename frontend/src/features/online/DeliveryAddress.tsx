import type { ReactNode } from "react";
import { Map, MapPin, Navigation, Phone } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { formatPhone } from "@/lib/phone";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { cn } from "@/lib/utils";
import { onlineOrdersMessages } from "./messages";
import { mapsUrl, routeUrl, type Coordinates } from "./state";

// The pending card puts the map button beside the address and its doorbell and floor notes.
export function DeliveryAddress({
  address,
  notes,
  action,
}: {
  address: string;
  notes: string | null;
  action?: ReactNode;
}) {
  const m = onlineOrdersMessages[useStaffLanguage()];
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-0.5 text-sm">
        <p className="flex items-start gap-2 font-medium">
          <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 wrap-break-word">{address}</span>
        </p>
        {notes && (
          <p className="mt-1 rounded-lg bg-warning-soft px-2.5 py-1.5 font-semibold wrap-break-word text-warning-soft-foreground">
            {m.doorbell(notes)}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

// Contact actions are outlined in the restaurant's colour so they read as actions at a glance.
const contactStyle = "border-primary/40 text-primary hover:text-primary";

// An icon that calls the customer, beside the number it calls.
export function CallIcon({ phone }: { phone: string }) {
  const m = onlineOrdersMessages[useStaffLanguage()];
  return (
    <a
      href={`tel:${phone}`}
      aria-label={`${m.callButton} ${formatPhone(phone)}`}
      className={cn(buttonVariants({ variant: "outline", size: "icon" }), contactStyle, "shrink-0")}
    >
      <Phone aria-hidden="true" />
    </a>
  );
}

// For a pending delivery the route from the restaurant helps staff pick the band. Without
// coordinates (including the rider's view after acceptance), open a search for the address.
export function MapButton({
  address,
  origin = null,
  compact = false,
}: {
  address: string;
  origin?: Coordinates | null;
  compact?: boolean;
}) {
  const m = onlineOrdersMessages[useStaffLanguage()];
  const label = origin ? m.routeButton : compact ? m.mapShort : m.mapButton;
  const Icon = origin ? Navigation : Map;
  return (
    <a
      href={origin ? routeUrl(origin, address) : mapsUrl(address)}
      target="_blank"
      rel="noreferrer"
      aria-label={`${label} · Google Maps · ${address}`}
      className={cn(
        buttonVariants({ variant: "outline" }),
        contactStyle,
        compact && "gap-1.5 px-2.5",
      )}
    >
      <Icon aria-hidden="true" />
      {label}
    </a>
  );
}

// Calling the customer and opening the address as labelled buttons side by side, where the number and
// the address show as text beside the customer (the in-progress list and the bills).
export function ContactActions({
  phone,
  address,
}: {
  phone: string | null;
  address: string | null;
}) {
  const m = onlineOrdersMessages[useStaffLanguage()];
  if (!phone && !address) return null;
  return (
    <div className={cn("grid gap-2", phone && address && "grid-cols-2")}>
      {phone && (
        <a
          href={`tel:${phone}`}
          aria-label={`${m.callButton} ${formatPhone(phone)}`}
          className={cn(buttonVariants({ variant: "outline" }), contactStyle)}
        >
          <Phone aria-hidden="true" />
          {m.callButton}
        </a>
      )}
      {address && <MapButton address={address} />}
    </div>
  );
}
