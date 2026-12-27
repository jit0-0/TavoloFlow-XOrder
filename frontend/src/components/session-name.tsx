import { sessionTitle, type SessionNaming } from "@/lib/session-label";
import { useStaffLanguage } from "@/lib/useStaffLanguage";

// Queue headings keep their own space for the wait. The target time spans the full row below.
export function SessionName({ session }: { session: SessionNaming }) {
  const language = useStaffLanguage();
  return (
    <span className="block min-w-0 wrap-break-word">
      {sessionTitle(session, language)}
      {session.online?.customerName && (
        <span className="block text-base font-semibold">{session.online.customerName}</span>
      )}
    </span>
  );
}
