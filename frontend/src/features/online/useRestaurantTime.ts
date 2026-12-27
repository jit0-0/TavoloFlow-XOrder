import { useQuery } from "@tanstack/react-query";
import type { AccountScope } from "@/features/accounts/api";
import { restaurantNow } from "@/lib/staff-time";
import { onlinePendingQuery } from "./api";

// Observe the banner's clock without triggering an online request, including in dine-in-only stores.
export function useRestaurantTime(account: AccountScope, now: number) {
  const sample = useQuery({ ...onlinePendingQuery(account), enabled: false }).data;
  return restaurantNow(sample, now);
}
