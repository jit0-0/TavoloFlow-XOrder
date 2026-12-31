import { ApiError, request, write, withTimeout } from "@/lib/api";
import type { RestaurantTheme } from "@/lib/theme";

export type CurrentAccount = {
  userId: string;
  username: string;
  role: "OWNER" | "STAFF";
  restaurantId: string;
  restaurantName: string;
  restaurantTheme: RestaurantTheme;
  // The services the platform turned on; they decide the navigation and which pages work.
  services: { dineIn: boolean; online: boolean };
  mustChangePassword: boolean;
};

// Private query keys and tab storage are scoped to the signed-in account within its restaurant.
export type AccountScope = Pick<CurrentAccount, "restaurantId" | "userId">;

export async function getCurrentAccount(signal?: AbortSignal): Promise<CurrentAccount | null> {
  try {
    return await request<CurrentAccount>("/api/auth/me", { signal: withTimeout(signal) });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export type SupabaseRestaurantOption = {
  restaurantId: string;
  name: string;
  role: "OWNER" | "STAFF";
};

export type LoginResult =
  | { kind: "account"; account: CurrentAccount }
  | { kind: "select-restaurant"; restaurants: SupabaseRestaurantOption[] }
  | { kind: "onboarding" };

// Kept only in this page's JS memory while the user chooses a workspace. Never persisted.
let pendingSupabaseAccessToken: string | null = null;

export function cancelRestaurantSelection() {
  pendingSupabaseAccessToken = null;
}

async function exchangeSupabaseToken(accessToken: string, restaurantId?: string) {
  return write<CurrentAccount>(
    "/api/auth/supabase-login",
    "POST",
    { accessToken, ...(restaurantId ? { restaurantId } : {}) },
    withTimeout(),
  );
}

export async function selectRestaurant(restaurantId: string): Promise<CurrentAccount> {
  if (!pendingSupabaseAccessToken) {
    throw new Error("Your sign-in session expired. Please sign in again.");
  }
  const account = await exchangeSupabaseToken(pendingSupabaseAccessToken, restaurantId);
  pendingSupabaseAccessToken = null;
  return account;
}

export async function login(email: string, password: string): Promise<LoginResult> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!url || !publishableKey) {
    throw new Error("Restaurant sign-in is not configured on this frontend.");
  }

  // Do not persist the Supabase token in browser storage. Exchange it for the HttpOnly
  // OORDERING cookie, then let the short-lived token fall out of memory.
  const response = await fetch(
    url.replace(/\/$/, "") + "/auth/v1/token?grant_type=password",
    {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      signal: withTimeout(),
      headers: {
        "Content-Type": "application/json",
        apikey: publishableKey,
      },
      body: JSON.stringify({ email: email.trim(), password }),
    },
  );
  const result = (await response.json().catch(() => ({}))) as {
    access_token?: string;
  };
  if (!response.ok || !result.access_token) {
    throw new ApiError(
      response.status,
      { code: "INVALID_CREDENTIALS", message: "The email or password is incorrect." },
      response.headers.get("Retry-After"),
    );
  }

  pendingSupabaseAccessToken = result.access_token;
  try {
    const account = await exchangeSupabaseToken(result.access_token);
    pendingSupabaseAccessToken = null;
    return { kind: "account", account };
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 403 &&
      error.code === "NO_ACTIVE_RESTAURANT_MEMBERSHIP"
    ) {
      pendingRegistrationAccessToken = result.access_token;
      getProvisioningKey();
      pendingSupabaseAccessToken = null;
      return { kind: "onboarding" };
    }
    if (
      error instanceof ApiError &&
      error.status === 409 &&
      error.code === "RESTAURANT_SELECTION_REQUIRED" &&
      Array.isArray(error.body.restaurants)
    ) {
      return {
        kind: "select-restaurant",
        restaurants: error.body.restaurants as SupabaseRestaurantOption[],
      };
    }
    pendingSupabaseAccessToken = null;
    throw error;
  }
}


type SupabaseSignupResponse = {
  access_token?: string;
};

let pendingRegistrationAccessToken: string | null = null;
const provisioningKeyStorage = "oordering.registration.idempotency";

function getProvisioningKey(): string {
  const existing = window.sessionStorage.getItem(provisioningKeyStorage);
  if (existing) return existing;
  const created = crypto.randomUUID();
  window.sessionStorage.setItem(provisioningKeyStorage, created);
  return created;
}

function clearPendingRegistration() {
  pendingRegistrationAccessToken = null;
  window.sessionStorage.removeItem(provisioningKeyStorage);
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
}

export function hasPendingRegistration(): boolean {
  return pendingRegistrationAccessToken !== null;
}

export function recoverRegistrationFromUrl(): boolean {
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const accessToken = fragment.get("access_token");
  const type = fragment.get("type");
  if (!accessToken || !["signup", "magiclink", "email"].includes(type ?? "")) return false;
  pendingRegistrationAccessToken = accessToken;
  getProvisioningKey();
  return true;
}

export async function registerOwner(
  fullName: string,
  email: string,
  password: string,
): Promise<"email-confirmation" | "business-setup"> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!url || !publishableKey) {
    throw new Error("Restaurant registration is not configured on this frontend.");
  }

  const baseUrl = url.replace(/\/$/, "");
  const redirectTo = window.location.origin + "/register";
  const response = await fetch(
    baseUrl + "/auth/v1/signup?redirect_to=" + encodeURIComponent(redirectTo),
    {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      signal: withTimeout(),
      headers: { "Content-Type": "application/json", apikey: publishableKey },
      body: JSON.stringify({
        email: email.trim(),
        password,
        data: { full_name: fullName.trim() },
      }),
    },
  );
  const result = (await response.json().catch(() => ({}))) as SupabaseSignupResponse;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      {
        code: "REGISTRATION_FAILED",
        message: "Unable to create the account. Check your details and try again.",
      },
      response.headers.get("Retry-After"),
    );
  }

  if (result.access_token) {
    const userResponse = await fetch(baseUrl + "/auth/v1/user", {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      signal: withTimeout(),
      headers: {
        apikey: publishableKey,
        Authorization: "Bearer " + result.access_token,
      },
    });
    const user = (await userResponse.json().catch(() => ({}))) as {
      email_confirmed_at?: string | null;
    };
    if (!userResponse.ok) {
      throw new ApiError(
        userResponse.status,
        { code: "REGISTRATION_VERIFY_FAILED", message: "Unable to verify the new account yet." },
        userResponse.headers.get("Retry-After"),
      );
    }
    if (user.email_confirmed_at) {
      pendingRegistrationAccessToken = result.access_token;
      getProvisioningKey();
      return "business-setup";
    }
  }

  return "email-confirmation";
}

export type RestaurantOnboardingInput = {
  name: string;
  slug: string;
  phone: string;
  address: string;
  defaultLanguage: "ne" | "en";
};

export async function createRestaurant(input: RestaurantOnboardingInput): Promise<CurrentAccount> {
  if (!pendingRegistrationAccessToken) {
    throw new Error(
      "Your verified sign-up session is missing. Open the confirmation link again or sign in.",
    );
  }

  const result = await write<{ account: CurrentAccount }>(
    "/api/onboarding/restaurant",
    "POST",
    {
      accessToken: pendingRegistrationAccessToken,
      idempotencyKey: getProvisioningKey(),
      ...input,
    },
    withTimeout(),
  );
  clearPendingRegistration();
  return result.account;
}

export const changePassword = (currentPassword: string, newPassword: string) =>
  write<CurrentAccount>(
    "/api/auth/change-password",
    "POST",
    { currentPassword, newPassword },
    withTimeout(),
  );

export async function logout(pushEndpoint: string | null, signal: AbortSignal) {
  try {
    await write<void>("/api/auth/logout", "POST", { pushEndpoint }, signal);
  } catch (error) {
    // An expired credential already means the current browser is signed out.
    if (!(error instanceof ApiError && error.status === 401)) throw error;
  }
}
