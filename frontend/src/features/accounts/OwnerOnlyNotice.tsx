import { Link } from "@tanstack/react-router";
import { Notice } from "@/components/notice";
import { buttonVariants } from "@/components/ui/button-variants";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { onlineOnly, type NavAccount } from "./state";
import { accountMessages } from "./messages";

// Saved owner links must also work on devices without the Floor tab.
export function OwnerOnlyNotice({ account, children }: { account: NavAccount; children: string }) {
  const m = accountMessages[useStaffLanguage()];
  const manage = onlineOnly(account);
  return (
    <Notice
      tone="warning"
      action={
        <Link
          to={manage ? "/staff/manage" : "/staff"}
          className={buttonVariants({ variant: "outline" })}
        >
          {manage ? m.nav.manage.label : m.back}
        </Link>
      }
    >
      {children}
    </Notice>
  );
}
