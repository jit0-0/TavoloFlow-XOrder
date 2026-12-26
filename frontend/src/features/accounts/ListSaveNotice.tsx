import type { UseQueryResult } from "@tanstack/react-query";
import { Notice } from "@/components/notice";
import { Button } from "@/components/ui/button";

// Only rendered after a successful write. Follow the list query so a later successful read,
// whether from this button or the page header, also clears the warning.
export function ListSaveNotice({
  query,
  messages,
  saved = messages.saved,
}: {
  query: Pick<UseQueryResult, "isError" | "isFetching" | "refetch">;
  messages: { saved: string; refreshFailed: string; refresh: string };
  saved?: string;
}) {
  if (!query.isError) return <Notice tone="success">{saved}</Notice>;
  return (
    <Notice
      tone="warning"
      action={
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {messages.refresh}
        </Button>
      }
    >
      {messages.refreshFailed}
    </Notice>
  );
}
