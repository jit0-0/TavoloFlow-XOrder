import { Link } from "@tanstack/react-router";
import { Notice } from "@/components/notice";
import { buttonVariants } from "@/components/ui/button-variants";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { accountMessages } from "./messages";

// Saved owner links must also work on devices without the Floor tab.
export function OwnerOnlyNotice({ children }: { children: string }) {
  const m = accountMessages[useStaffLanguage()];
  return (
    <Notice
      tone="warning"
      action={
        <Link to="/staff" className={buttonVariants({ variant: "outline" })}>
          {m.back}
        </Link>
      }
    >
      {children}
    </Notice>
  );
}
