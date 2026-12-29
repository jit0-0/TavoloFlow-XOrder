import type { AccountScope } from "@/features/accounts/api";
import { request, write } from "@/lib/api";
import { storeKey } from "@/lib/store-views";
import type { Language, Names } from "@/lib/language";
import type { OptionSnapshot } from "@/lib/options";
import type { SessionNaming } from "@/lib/session-label";

export type PassItem = Names &
  SessionNaming & {
    id: string;
    orderId: string;
    // The whole order's status: NEW while any of its dishes is still in the kitchen.
    orderStatus: "NEW" | "PROCESSED";
    sessionId: string;
    defaultLanguage: Language;
    itemCode: string | null;
    quantity: number;
    remark: string | null;
    options: OptionSnapshot[];
    readyAt: string;
    servedAt: string | null;
  };
export type PassPage = {
  items: PassItem[];
  nextCursor: string | null;
  totalCount: number;
  // The newest waiting dish's ready time, restaurant-wide; it advances only when a dish is made ready.
  latestReadyAt: string | null;
  receivedAt: number;
};
export const passKey = (account: AccountScope) => storeKey("pass", account);

export async function readPass(cursor: string | null, signal: AbortSignal): Promise<PassPage> {
  const params = new URLSearchParams({ limit: "100" });
  if (cursor) params.set("cursor", cursor);
  const result = await request<Omit<PassPage, "receivedAt">>(`/api/staff/pass?${params}`, {
    signal,
  });
  return { ...result, receivedAt: Date.now() };
}

// Only a READY dine-in dish not yet served is accepted.
export async function markServed(item: Pick<PassItem, "id" | "orderId">, signal: AbortSignal) {
  const result = await write<PassItem>(
    `/api/staff/orders/${item.orderId}/items/${item.id}/served`,
    "POST",
    {},
    signal,
  );
  if (result.id !== item.id || typeof result.servedAt !== "string")
    throw new Error("Invalid pass response");
}

// The server determines which lines to stamp under the session lock.
export async function handOverSession(sessionId: string, signal: AbortSignal) {
  const result = await write<{ sessionId: string; servedCount: number }>(
    `/api/staff/sessions/${sessionId}/handover`,
    "POST",
    {},
    signal,
  );
  if (
    result.sessionId !== sessionId ||
    !Number.isInteger(result.servedCount) ||
    result.servedCount < 1
  )
    throw new Error("Invalid handover response");
}
