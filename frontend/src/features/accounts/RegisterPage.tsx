import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, Mail } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { Notice } from "@/components/notice";
import { Field, FieldLabel, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import { AccountCard, AccountCardHeader } from "./AccountLayout";
import { LanguageSwitch } from "./LanguageSwitch";
import { PasswordInput } from "./PasswordInput";
import {
  createRestaurant,
  hasPendingRegistration,
  recoverRegistrationFromUrl,
  registerOwner,
} from "./api";
import { replaceAccount } from "./queries";

type Stage = "signup" | "email" | "business";

const copy = {
  en: {
    register: "Create your OORDERING account",
    registerDescription:
      "Start by creating your owner account. We’ll verify your email before setting up your restaurant.",
    fullName: "Your full name",
    email: "Email address",
    password: "Password",
    createAccount: "Create account",
    creating: "Creating account…",
    checkEmail: "Check your email",
    checkEmailDescription:
      "We sent a verification link if this address can be registered. Open it in this browser to continue setting up your restaurant.",
    business: "Set up your restaurant",
    businessDescription:
      "Add the basic details now. You can complete your menu, tables and QR codes after signing in.",
    restaurantName: "Restaurant name",
    url: "Restaurant URL",
    phone: "Phone number",
    address: "Restaurant address",
    language: "Default menu language",
    nepali: "Nepali",
    english: "English",
    createRestaurant: "Create restaurant",
    creatingRestaurant: "Setting up restaurant…",
    backToLogin: "Back to sign in",
    genericError: "Something went wrong. Check your connection and try again.",
    signupError: "We couldn’t create the account. Check the details and try again.",
    verified: "Email verified. Finish the restaurant details below.",
    slugHint: "Use 3–40 lowercase letters, numbers or hyphens.",
  },
  ne: {
    register: "आफ्नो OORDERING खाता बनाउनुहोस्",
    registerDescription:
      "पहिले सञ्चालक खाता बनाउनुहोस्। रेस्टुरेन्ट सेटअप गर्नुअघि इमेल पुष्टि गरिनेछ।",
    fullName: "तपाईंको पूरा नाम",
    email: "इमेल ठेगाना",
    password: "पासवर्ड",
    createAccount: "खाता बनाउनुहोस्",
    creating: "खाता बनाउँदैछ…",
    checkEmail: "आफ्नो इमेल जाँच गर्नुहोस्",
    checkEmailDescription:
      "दर्ता गर्न मिल्ने भए हामीले पुष्टि लिङ्क पठाएका छौँ। यही ब्राउजरमा लिङ्क खोल्नुहोस् र रेस्टुरेन्ट सेटअप जारी राख्नुहोस्।",
    business: "आफ्नो रेस्टुरेन्ट सेटअप गर्नुहोस्",
    businessDescription:
      "अहिले आधारभूत विवरण राख्नुहोस्। मेनु, टेबल र QR कोड साइन इन गरेपछि सेटअप गर्न सक्नुहुन्छ।",
    restaurantName: "रेस्टुरेन्टको नाम",
    url: "रेस्टुरेन्ट URL",
    phone: "फोन नम्बर",
    address: "रेस्टुरेन्टको ठेगाना",
    language: "मेनुको मुख्य भाषा",
    nepali: "नेपाली",
    english: "अङ्ग्रेजी",
    createRestaurant: "रेस्टुरेन्ट बनाउनुहोस्",
    creatingRestaurant: "रेस्टुरेन्ट सेटअप हुँदैछ…",
    backToLogin: "साइन इनमा फर्कनुहोस्",
    genericError: "केही समस्या भयो। इन्टरनेट जाँचेर फेरि प्रयास गर्नुहोस्।",
    signupError: "खाता बनाउन सकिएन। विवरण जाँचेर फेरि प्रयास गर्नुहोस्।",
    verified: "इमेल पुष्टि भयो। तल रेस्टुरेन्टको विवरण पूरा गर्नुहोस्।",
    slugHint: "३–४० साना अङ्ग्रेजी अक्षर, अंक वा हाइफन प्रयोग गर्नुहोस्।",
  },
} as const;

function makeSlug(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function RegisterPage() {
  const language = useStaffLanguage();
  const t = copy[language === "ne" ? "ne" : "en"];
  const navigate = useNavigate();
  const [stage, setStage] = useState<Stage>("signup");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [defaultLanguage, setDefaultLanguage] = useState<"ne" | "en">(
    language === "ne" ? "ne" : "en",
  );
  const [urlError, setUrlError] = useState("");

  useEffect(() => {
    if (recoverRegistrationFromUrl() || hasPendingRegistration()) setStage("business");
    const params = new URLSearchParams(window.location.search);
    if (params.get("error")) {
      setUrlError(
        "The email confirmation link is invalid or has expired. Request a new link or sign in.",
      );
    }
  }, []);

  const signup = useMutation({
    mutationFn: (value: { fullName: string; email: string; password: string }) =>
      registerOwner(value.fullName, value.email, value.password),
    onSuccess: (next) => setStage(next === "business-setup" ? "business" : "email"),
  });

  const provision = useMutation({
    mutationFn: createRestaurant,
    onSuccess: async (account) => {
      await replaceAccount(account);
      await navigate({ to: "/staff", replace: true });
    },
  });

  function submitSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    signup.mutate({
      fullName: String(data.get("fullName")),
      email: String(data.get("email")),
      password: String(data.get("password")),
    });
  }

  function submitBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    provision.mutate({
      name: String(data.get("name")),
      slug: String(data.get("slug")),
      phone: String(data.get("phone")),
      address: String(data.get("address")),
      defaultLanguage,
    });
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col items-center gap-5 px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-10">
      <header className="flex flex-col items-center gap-3">
        <BrandMark
          caption={language === "ne" ? "रेस्टुरेन्ट कार्यक्षेत्र" : "Restaurant workspace"}
        />
        <LanguageSwitch />
      </header>
      <AccountCard>
        {stage === "signup" && (
          <>
            <AccountCardHeader title={t.register} description={t.registerDescription} />
            <form onSubmit={submitSignup} className="space-y-4" aria-busy={signup.isPending}>
              <FieldSet disabled={signup.isPending}>
                <Field>
                  <FieldLabel htmlFor="register-full-name">{t.fullName}</FieldLabel>
                  <Input
                    id="register-full-name"
                    name="fullName"
                    autoComplete="name"
                    required
                    maxLength={120}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="register-email">{t.email}</FieldLabel>
                  <Input
                    id="register-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                  />
                </Field>
                <PasswordInput
                  name="password"
                  label={t.password}
                  autoComplete="new-password"
                  minimum={8}
                />
                {signup.isError && (
                  <Notice tone="error">
                    {errorMessage(signup.error, t.signupError, language)}
                  </Notice>
                )}
                <Button type="submit" size="lg" className="w-full" disabled={signup.isPending}>
                  {signup.isPending ? <Spinner /> : <ArrowRight aria-hidden="true" />}
                  {signup.isPending ? t.creating : t.createAccount}
                </Button>
              </FieldSet>
            </form>
          </>
        )}

        {stage === "email" && (
          <div className="space-y-4 text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-full bg-muted">
              <Mail aria-hidden="true" />
            </div>
            <AccountCardHeader title={t.checkEmail} description={t.checkEmailDescription} />
            <Link
              to="/staff/login"
              className="inline-flex h-10 w-full items-center justify-center rounded-md border border-input text-sm font-medium hover:bg-muted"
            >
              {t.backToLogin}
            </Link>
          </div>
        )}

        {stage === "business" && (
          <>
            <div className="flex items-center gap-2 text-sm font-medium text-primary">
              <CheckCircle2 aria-hidden="true" />
              {t.verified}
            </div>
            <AccountCardHeader title={t.business} description={t.businessDescription} />
            <form
              onSubmit={submitBusiness}
              className="space-y-4"
              aria-busy={provision.isPending}
            >
              <FieldSet disabled={provision.isPending}>
                <Field>
                  <FieldLabel htmlFor="restaurant-name">{t.restaurantName}</FieldLabel>
                  <Input
                    id="restaurant-name"
                    name="name"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(event) => {
                      const value = event.target.value;
                      setName(value);
                      if (!slugEdited) setSlug(makeSlug(value));
                    }}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="restaurant-slug">{t.url}</FieldLabel>
                  <Input
                    id="restaurant-slug"
                    name="slug"
                    required
                    minLength={3}
                    maxLength={40}
                    pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]"
                    value={slug}
                    onChange={(event) => {
                      setSlugEdited(true);
                      setSlug(event.target.value.toLowerCase());
                    }}
                  />
                  <p className="text-xs text-muted-foreground">{t.slugHint}</p>
                </Field>
                <Field>
                  <FieldLabel htmlFor="restaurant-phone">{t.phone}</FieldLabel>
                  <Input
                    id="restaurant-phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    maxLength={30}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="restaurant-address">{t.address}</FieldLabel>
                  <Input
                    id="restaurant-address"
                    name="address"
                    autoComplete="street-address"
                    maxLength={500}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="restaurant-language">{t.language}</FieldLabel>
                  <select
                    id="restaurant-language"
                    value={defaultLanguage}
                    onChange={(event) => setDefaultLanguage(event.target.value as "ne" | "en")}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="ne">{t.nepali}</option>
                    <option value="en">{t.english}</option>
                  </select>
                </Field>
                {provision.isError && (
                  <Notice tone="error">
                    {errorMessage(provision.error, t.genericError, language)}
                  </Notice>
                )}
                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={provision.isPending}
                >
                  {provision.isPending ? <Spinner /> : <ArrowRight aria-hidden="true" />}
                  {provision.isPending ? t.creatingRestaurant : t.createRestaurant}
                </Button>
              </FieldSet>
            </form>
          </>
        )}

        {urlError && <Notice tone="error">{urlError}</Notice>}
        <p className="text-center text-sm text-muted-foreground">
          <Link to="/staff/login" className="underline underline-offset-4">
            {t.backToLogin}
          </Link>
        </p>
      </AccountCard>
    </main>
  );
}
