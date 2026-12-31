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

export async function login(email: string, password: string) {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!url || !publishableKey) {
    throw new Error("Restaurant sign-in is not configured on this frontend.");
  }

  // Do not persist the Supabase token in browser storage. Exchange it for the HttpOnly
  // OORDERING cookie, then let the short-lived token fall out of memory.
  const response = await fetch(
    \`${url.replace(/\/$/, "")}/auth/v1/token?grant_type=password\`,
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

  return write<CurrentAccount>(
    "/api/auth/supabase-login",
    "POST",
    { accessToken: result.access_token },
    withTimeout(),
  );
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
