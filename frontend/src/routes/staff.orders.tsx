import { createFileRoute, useRouter } from "@tanstack/react-router";
import { BillingPage } from "@/features/billing/BillingPage";
import { billBackToOnline, billingSearch } from "@/features/billing/state";

declare module "@tanstack/react-router" {
  interface HistoryState {
    billFromOnline?: string;
  }
}

export const Route = createFileRoute("/staff/orders")({
  validateSearch: billingSearch,
  component: function OrdersRoute() {
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    const router = useRouter();
    function select(sessionId: string) {
      const current = router.history.location;
      if (!sessionId && billBackToOnline(search.sessionId, current.state.billFromOnline)) {
        if (router.history.canGoBack()) router.history.back();
        else void navigate({ to: "/staff/online", replace: true });
        return;
      }
      void navigate({ search: { sessionId: sessionId || undefined }, state: {} });
    }
    return <BillingPage sessionId={search.sessionId} select={select} />;
  },
});
