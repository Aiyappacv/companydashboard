/**
 * Shared signals for keeping every dashboard view in sync after persisted data changes.
 *
 * `dashboard:data-mutated` tells the DashboardProvider to refetch the full model.
 * Once that refetch succeeds the provider emits `dashboard:data-refreshed`, which is
 * what the workforce KPIs, project headcount table and project breakdown listen to.
 *
 * The localStorage key adds cross-tab propagation: a `storage` event fires in every
 * other open tab of the same origin, so an import is reflected there in real time too.
 */
export const DASHBOARD_DATA_MUTATED = "dashboard:data-mutated";
export const DASHBOARD_DATA_REFRESHED = "dashboard:data-refreshed";

const DATA_VERSION_STORAGE_KEY = "dashboard:data-version";

export function isDashboardDataVersionKey(key: string | null): boolean {
  return key === DATA_VERSION_STORAGE_KEY;
}

/**
 * Broadcast that data was imported or mutated.
 *
 * Same tab: the provider silently refreshes and emits `dashboard:data-refreshed`,
 * causing all dependent panels to reload. Other tabs: their providers refresh via
 * the storage event. Safe to call on the server (no-op).
 */
export function notifyDashboardDataChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DASHBOARD_DATA_MUTATED));
  try {
    window.localStorage.setItem(DATA_VERSION_STORAGE_KEY, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  } catch {
    // Storage can be unavailable (private mode/quota); same-tab sync still works.
  }
}
