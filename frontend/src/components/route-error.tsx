import { Button } from "@/components/ui/button";
import { accountMessages } from "@/features/accounts/messages";
import { useFallbackLanguage } from "@/features/public-menu/useGuestLanguage";
import { useDocumentLanguage } from "@/lib/useDocumentLanguage";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import type { Language } from "@/lib/language";

// Keep this in the initial bundle. A missing route chunk cannot load its own recovery UI.
export function RouteError() {
  const language = useStaffLanguage();
  return /^\/(q|r|o)\//.test(window.location.pathname) ? (
    <CustomerError />
  ) : (
    <ReloadPage language={language} />
  );
}

function CustomerError() {
  const [language] = useFallbackLanguage();
  return <ReloadPage language={language} />;
}

function ReloadPage({ language }: { language: Language }) {
  useDocumentLanguage(language);
  const m = accountMessages[language];
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 p-6 text-center">
      <h1 className="text-xl font-semibold" role="alert">
        {m.pageFailed}
      </h1>
      <Button onClick={() => window.location.reload()}>{m.reloadPage}</Button>
    </main>
  );
}
