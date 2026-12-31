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
  | { kind: "select-restaurant"; restaurants: SupabaseRestaurantOption[] };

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
  const token = pendingSupabaseAccessToken;
  try {
    const account = await exchangeSupabaseToken(token, restaurantId);
    pendingSupabaseAccessToken = null;
    return account;
  } catch (error) {
    if (!(error instanceof ApiError && error.code === "RESTAURANT_SELECTION_REQUIRED")) {
      pendingSupabaseAccessToken = null;
    }
    throw error;
  }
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
