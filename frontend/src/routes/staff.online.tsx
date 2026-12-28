import { ordersSearch } from "@/features/online/workspace";
import { createFileRoute } from "@tanstack/react-router";
import { OnlineOrdersPage } from "@/features/online/OnlineOrdersPage";

declare module "@tanstack/react-router" {
  interface HistoryState {
    preparationStart?: string;
  }
}

export const Route = createFileRoute("/staff/online")({
  validateSearch: ordersSearch,
  component: OnlineOrdersPage,
});
