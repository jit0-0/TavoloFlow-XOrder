import { useId, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Notice } from "@/components/notice";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Field, FieldLabel, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiError, errorMessage } from "@/lib/api";
import { useStaffLanguage } from "@/lib/useStaffLanguage";
import {
  cancelRestaurantSelection,
  login,
  selectRestaurant,
  type SupabaseRestaurantOption,
} from "./api";
import { replaceAccount } from "./queries";
import { accountMessages } from "./messages";
import { VerifyIdentityButton } from "./AccountFeedback";
import { AccountCard, AccountCardHeader } from "./AccountLayout";
import { AuthBoundary } from "./AuthBoundary";
import { PasswordInput } from "./PasswordInput";

function LoginForm() {
  const language = useStaffLanguage();
  const m = accountMessages[language];
  const navigate = useNavigate();
  const emailId = useId();
  const [restaurants, setRestaurants] = useState<SupabaseRestaurantOption[]>([]);
  const mutation = useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      login(email, password),
    onSuccess: async (result) => {
      if (result.kind === "account") {
        await replaceAccount(result.account);
      } else if (result.kind === "select-restaurant") {
        setRestaurants(result.restaurants);
      } else {
        await navigate({ to: "/register", search: { setup: "1" } as never });
      }
    },
  });
  const selectionMutation = useMutation({
    mutationFn: selectRestaurant,
    onSuccess: async (account) => {
      setRestaurants([]);
      await replaceAccount(account);
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending || selectionMutation.isPending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    mutation.mutate(
      { email: String(data.get("email")), password: String(data.get("password")) },
      { onSuccess: () => form.reset() },
    );
  }
  return (
    <>
      <AccountCardHeader title={m.loginTitle} description={m.loginFootnote} />
      <form
        onSubmit={submit}
        className="space-y-4"
        aria-busy={mutation.isPending || selectionMutation.isPending}
      >
        <FieldSet
          disabled={mutation.isPending || selectionMutation.isPending || restaurants.length > 0}
          className="gap-5"
        >
          <Field data-disabled={mutation.isPending}>
            <FieldLabel htmlFor={emailId}>{m.email}</FieldLabel>
            <Input
              id={emailId}
              name="email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={254}
              disabled={mutation.isPending}
            />
          </Field>
          <PasswordInput
            name="password"
            label={m.password}
            autoComplete="current-password"
            disabled={mutation.isPending}
          />
          {mutation.isError && (
            <Notice tone="error">{errorMessage(mutation.error, m.loginUnknown, language)}</Notice>
          )}
          <Button type="submit" size="lg" disabled={mutation.isPending} className="w-full">
            {mutation.isPending ? <Spinner /> : <ArrowRight aria-hidden="true" />}
            <span aria-live="polite">{mutation.isPending ? m.loggingIn : m.login}</span>
          </Button>
        </FieldSet>
        {mutation.isError &&
          !(mutation.error instanceof ApiError && mutation.error.status < 500) && (
            <VerifyIdentityButton />
          )}
      </form>
      {restaurants.length > 0 && (
        <section className="mt-5 space-y-3" aria-labelledby="restaurant-selection-title">
          <h2 id="restaurant-selection-title" className="text-sm font-semibold">
            {m.chooseRestaurant}
          </h2>
          <p className="text-sm text-muted-foreground">{m.chooseRestaurantDescription}</p>
          <div className="grid gap-2">
            {restaurants.map((restaurant) => (
              <Button
                key={restaurant.restaurantId}
                type="button"
                variant="outline"
                className="w-full justify-between"
                disabled={selectionMutation.isPending}
                onClick={() => selectionMutation.mutate(restaurant.restaurantId)}
              >
                <span className="truncate">{restaurant.name}</span>
                <span className="ml-3 text-xs text-muted-foreground">{restaurant.role}</span>
              </Button>
            ))}
          </div>
          {selectionMutation.isError && (
            <Notice tone="error">
              {errorMessage(selectionMutation.error, m.loginUnknown, language)}
            </Notice>
          )}
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            disabled={selectionMutation.isPending}
            onClick={() => {
              cancelRestaurantSelection();
              setRestaurants([]);
              selectionMutation.reset();
            }}
          >
            {m.cancel}
          </Button>
        </section>
      )}
      <p className="text-center text-sm">
        <Link to="/register" className="font-medium underline underline-offset-4">
          {language === "ne" ? "नयाँ रेस्टुरेन्ट दर्ता गर्नुहोस्" : "Create a restaurant account"}
        </Link>
      </p>
      <p className="text-center text-xs leading-6 text-muted-foreground">{m.sessionNote}</p>
    </>
  );
}

export function LoginPage() {
  return (
    <AccountCard>
      <AuthBoundary mode="login">{() => <LoginForm />}</AuthBoundary>
    </AccountCard>
  );
}
