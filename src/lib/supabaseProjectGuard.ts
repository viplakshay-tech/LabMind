const CONFIRMATION_KEY = "labmind.confirmed-development-project-ref";

export function getConfiguredSupabaseProjectRef(): string {
  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!configuredUrl) return "not configured";

  try {
    const hostname = new URL(configuredUrl).hostname;
    return hostname.endsWith(".supabase.co")
      ? hostname.slice(0, -".supabase.co".length)
      : hostname;
  } catch {
    return "unrecognized endpoint";
  }
}

export function hasConfirmedDevelopmentProject(): boolean {
  if (typeof window === "undefined") return false;
  const projectRef = getConfiguredSupabaseProjectRef();
  return (
    projectRef !== "not configured" &&
    projectRef !== "unrecognized endpoint" &&
    window.localStorage.getItem(CONFIRMATION_KEY) === projectRef
  );
}

export function saveDevelopmentProjectConfirmation(confirmed: boolean): void {
  if (typeof window === "undefined") return;
  const projectRef = getConfiguredSupabaseProjectRef();
  if (!confirmed || projectRef === "not configured" || projectRef === "unrecognized endpoint") {
    window.localStorage.removeItem(CONFIRMATION_KEY);
    return;
  }
  window.localStorage.setItem(CONFIRMATION_KEY, projectRef);
}
