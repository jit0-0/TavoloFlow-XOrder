import type { CurrentAccount } from "./api";

// Pure navigation rules, node-tested: which store pages each role sees for the services the platform
// turned on. navigation.ts adds the labels and icons.
export type StaffRoute =
  | "/staff"
  | "/staff/manage"
  | "/staff/floor"
  | "/staff/kitchen"
  | "/staff/pass"
  | "/staff/orders"
  | "/staff/menu"
  | "/staff/tables"
  | "/staff/online"
  | "/staff/online-settings"
  | "/staff/history"
  | "/staff/settings"
  | "/staff/subscription";

export type NavAccount = Pick<CurrentAccount, "role" | "services">;

export function onlineOnly({ services }: NavAccount) {
  return services.online && !services.dineIn;
}

// Shared by phone tabs and the tablet rail. With both services, Menu moves to Home.
export function staffNavRoutes(account: NavAccount): StaffRoute[] {
  if (onlineOnly(account)) return ["/staff/online", "/staff/menu", "/staff/manage"];
  return [
    "/staff",
    "/staff/floor",
    "/staff/kitchen",
    account.role === "OWNER" ? "/staff/orders" : "/staff/pass",
    account.services.online ? "/staff/online" : "/staff/menu",
  ];
}

// Less frequent pages, listed on the home page only.
export function staffManagementRoutes(account: NavAccount): StaffRoute[] {
  const service: StaffRoute[] = [
    ...(staffNavRoutes(account).includes("/staff/menu") ? [] : (["/staff/menu"] as const)),
    ...(account.services.dineIn ? (["/staff/tables"] as const) : []),
    ...(account.services.online ? (["/staff/online-settings"] as const) : []),
  ];
  if (account.role !== "OWNER") return [...service, "/staff/history"];
  // STAFF have Pass as a tab; OWNER's fourth tab is Bill, so Pass, which exists only with QR dine-in,
  // stays here for them.
  return [
    ...service,
    ...(account.services.dineIn ? (["/staff/pass"] as const) : []),
    "/staff/history",
    "/staff/settings",
    "/staff/subscription",
  ];
}

// Which installation steps fit this device. iPadOS reports a Mac user agent, so a Mac with a touch
// screen counts as an iPad (no Mac has one).
export type InstallDevice = "apple" | "android" | "desktop";
export function installDevice(userAgent: string, maxTouchPoints: number): InstallDevice {
  if (/iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes("Macintosh") && maxTouchPoints > 1))
    return "apple";
  return /Android/.test(userAgent) ? "android" : "desktop";
}
