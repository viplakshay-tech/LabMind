"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import type { ResearchProject } from "@/lib/research/researchTypes";
import {
  backUpResearchProjectsToInstitution,
  loadResearchProjectsFromInstitution,
} from "@/lib/research/supabaseResearchRepository";
import { Building2, CheckCircle2, CloudOff, LoaderCircle, LogIn, LogOut, ShieldCheck, UserPlus } from "lucide-react";

import { supabase, supabaseConfigured } from "@/lib/supabase";
import ResearchCollaborationManager from "@/components/research/ResearchCollaborationManager";
import {
  getConfiguredSupabaseProjectRef,
  hasConfirmedDevelopmentProject,
  saveDevelopmentProjectConfirmation,
} from "@/lib/supabaseProjectGuard";

type AccountStatus = "checking" | "unconfigured" | "signed-out" | "signed-in";

type Institution = {
  id: string;
  name: string;
  slug: string;
  institution_type: string;
  role: string;
};

const CONFIGURED_PROJECT_REF = getConfiguredSupabaseProjectRef();

const INSTITUTION_TYPES = [
  ["university", "University"],
  ["college", "College"],
  ["school", "School"],
  ["research-institute", "Research institute"],
  ["industrial-training", "Industrial training centre"],
  ["corporate-r-and-d", "Corporate R&D"],
  ["independent-lab", "Independent laboratory"],
  ["other", "Other"],
] as const;

async function getUserInstitutions(userId: string): Promise<Institution[]> {
  const memberships = await supabase
    .from("institution_memberships")
    .select("institution_id, role")
    .eq("user_id", userId)
    .eq("status", "active");

  if (memberships.error) {
    throw new Error(memberships.error.message);
  }

  const rows = memberships.data ?? [];
  const ids = rows.map((row) => row.institution_id).filter(Boolean);
  if (ids.length === 0) return [];

  const institutionResult = await supabase
    .from("institutions")
    .select("id, name, slug, institution_type")
    .in("id", ids)
    .order("name", { ascending: true });

  if (institutionResult.error) {
    throw new Error(institutionResult.error.message);
  }

  return (institutionResult.data ?? []).map((institution) => ({
    ...institution,
    role:
      rows.find((membership) => membership.institution_id === institution.id)
        ?.role ?? "member",
  }));
}

function makeSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 52);
}

export default function ResearchAccountPanel({
  localProjects,
  onRestoreCloudProjects,
}: {
  localProjects: ResearchProject[];
  onRestoreCloudProjects: (projects: ResearchProject[]) => void;
}) {
  const [status, setStatus] = useState<AccountStatus>("checking");
  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [activeInstitutionId, setActiveInstitutionId] = useState("");
  const [institutionName, setInstitutionName] = useState("");
  const [institutionType, setInstitutionType] = useState("university");
  const [busy, setBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const [developmentProjectConfirmed, setDevelopmentProjectConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;

    function applySession(nextUser: User | null) {
      window.setTimeout(async () => {
        if (cancelled) return;

        setUser(nextUser);
        setStatus(nextUser ? "signed-in" : "signed-out");
        setError("");

        if (!nextUser) {
          setInstitutions([]);
          setActiveInstitutionId("");
          window.localStorage.removeItem("labmind.active-institution-id");
          return;
        }

        try {
          const available = await getUserInstitutions(nextUser.id);
          if (cancelled) return;
          setInstitutions(available);

          const savedId = window.localStorage.getItem(
            "labmind.active-institution-id",
          );
          const nextId = available.some((item) => item.id === savedId)
            ? savedId ?? ""
            : available[0]?.id ?? "";

          setActiveInstitutionId(nextId);
          if (nextId) {
            window.localStorage.setItem(
              "labmind.active-institution-id",
              nextId,
            );
          }
        } catch (loadError) {
          if (cancelled) return;
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load institution memberships.",
          );
        }
      }, 0);
    }

    if (!supabaseConfigured) {
      const timer = window.setTimeout(() => {
        if (!cancelled) setStatus("unconfigured");
      }, 0);

      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session?.user ?? null);
    });

    const timer = window.setTimeout(() => {
      setDevelopmentProjectConfirmed(hasConfirmedDevelopmentProject());
      void supabase.auth.getSession().then(({ data: sessionData, error: sessionError }) => {
        if (cancelled) return;
        if (sessionError) {
          setError(sessionError.message);
          setStatus("signed-out");
          return;
        }
        applySession(sessionData.session?.user ?? null);
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      data.subscription.unsubscribe();
    };
  }, []);

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!developmentProjectConfirmed) {
      setError("Confirm in the Supabase dashboard that this endpoint belongs to the LabMind development/staging project before signing in or creating an account.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");

    try {
      if (mode === "sign-in") {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;
        setMessage("Signed in. Your active institution memberships are loading.");
      } else {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;

        if (data.session) {
          setMessage("Account created and signed in.");
        } else {
          setMessage("Account created. Check your email to confirm the address, then sign in.");
        }
      }
    } catch (authError) {
      setError(
        authError instanceof Error
          ? authError.message
          : "Authentication failed. Check the email and password and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: authError } = await supabase.auth.signOut();
      if (authError) throw authError;
      setMessage("Signed out.");
    } catch (authError) {
      setError(
        authError instanceof Error ? authError.message : "Sign-out failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateInstitution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!developmentProjectConfirmed) {
      setError("Confirm the development/staging project before creating an institution.");
      return;
    }
    if (!user || !institutionName.trim()) return;

    const slug = makeSlug(institutionName);
    if (!slug) {
      setError("Enter a valid institution name.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { data, error: insertError } = await supabase
        .from("institutions")
        .insert({
          name: institutionName.trim(),
          slug,
          institution_type: institutionType,
          created_by: user.id,
        })
        .select("id, name, slug, institution_type")
        .single();

      if (insertError) throw insertError;

      const created: Institution = {
        ...data,
        role: "owner",
      };
      setInstitutions((current) =>
        [...current, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setActiveInstitutionId(created.id);
      window.localStorage.setItem(
        "labmind.active-institution-id",
        created.id,
      );
      setInstitutionName("");
      setMessage("Institution created. You are its owner.");
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Institution creation failed. Confirm the research migrations are deployed to this development project.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleBackupLocalProjects() {
    if (!developmentProjectConfirmed || !activeInstitutionId || !user) {
      setError("Verify the development project and select an active institution before backing up.");
      return;
    }
    if (localProjects.length === 0) {
      setBackupMessage("There are no local research projects to back up.");
      return;
    }

    setBackupBusy(true);
    setError("");
    setBackupMessage("");

    try {
      const result = await backUpResearchProjectsToInstitution(
        localProjects,
        activeInstitutionId,
      );
      const failureSummary = result.failures
        .slice(0, 3)
        .map((failure) => failure.title + ": " + failure.reason)
        .join(" · ");

      if (result.failures.length > 0) {
        setBackupMessage(
          "Backed up " + result.saved + " of " + localProjects.length +
          " projects. " + failureSummary,
        );
      } else {
        setBackupMessage(
          "Backed up " + result.saved +
          " research projects and their current child records to the selected institution.",
        );
      }
    } catch (backupError) {
      setError(
        backupError instanceof Error
          ? backupError.message
          : "Research backup failed.",
      );
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleRestoreCloudProjects() {
    if (!developmentProjectConfirmed || !activeInstitutionId || !user) {
      setError("Verify the development project and select an active institution before restoring.");
      return;
    }

    setRestoreBusy(true);
    setError("");
    setBackupMessage("");

    try {
      const remoteProjects = await loadResearchProjectsFromInstitution(
        activeInstitutionId,
      );
      onRestoreCloudProjects(remoteProjects);
      setBackupMessage(
        "Loaded " + remoteProjects.length +
        " cloud research projects into this browser. Existing local projects with matching IDs were refreshed.",
      );
    } catch (restoreError) {
      setError(
        restoreError instanceof Error
          ? restoreError.message
          : "Unable to restore cloud research projects.",
      );
    } finally {
      setRestoreBusy(false);
    }
  }

  function selectInstitution(institutionId: string) {
    setActiveInstitutionId(institutionId);
    window.localStorage.setItem(
      "labmind.active-institution-id",
      institutionId,
    );
  }

  return (
    <section className="mt-5 rounded-3xl border border-slate-800 bg-[#0B111A] p-5 md:p-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-cyan-300">
            <ShieldCheck className="h-4 w-4" />
            Institutional account
          </div>
          <h2 className="mt-2 text-lg font-semibold text-white">
            Account and institution access
          </h2>
          <p className="mt-1 text-xs leading-6 text-slate-500">
            Sign in with Supabase Auth and create or select an institution workspace.
            Research projects remain browser-local until cloud persistence is enabled.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-full border border-amber-400/15 bg-amber-400/5 px-3 py-2 text-[9px] font-mono uppercase tracking-wider text-amber-200">
          <CloudOff className="h-3.5 w-3.5" />
          Research sync not enabled
        </div>
      </div>

      {status === "checking" && (
        <div className="mt-5 flex items-center gap-2 text-xs text-slate-500">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          Checking Supabase configuration and session…
        </div>
      )}

      {status === "unconfigured" && (
        <div className="mt-5 rounded-2xl border border-amber-400/15 bg-amber-400/5 p-4 text-xs leading-6 text-amber-100/80">
          Supabase credentials are not configured in this environment. Copy
          <code className="mx-1 rounded bg-black/30 px-1.5 py-0.5">.env.example</code>
          to
          <code className="mx-1 rounded bg-black/30 px-1.5 py-0.5">.env.local</code>
          and add the URL and publishable/anon key from the verified development project.
          No project has been linked or modified by this screen.
        </div>
      )}

      {status !== "checking" && status !== "unconfigured" && (
        <div className="mt-5 rounded-2xl border border-amber-400/15 bg-amber-400/5 p-4">
          <div className="text-[9px] font-mono uppercase tracking-wider text-amber-200">
            Verify the target before using cloud Auth
          </div>
          <div className="mt-2 text-xs text-slate-300">
            Configured Supabase project ref: <code className="rounded bg-black/30 px-1.5 py-0.5 text-cyan-200">{CONFIGURED_PROJECT_REF}</code>
          </div>
          <p className="mt-2 text-[10px] leading-5 text-slate-500">
            Compare this ref with the project URL and environment label in the Supabase dashboard. Do not continue if this is production or you are unsure.
            <a href="https://supabase.com/dashboard/projects" target="_blank" rel="noreferrer" className="ml-1 text-cyan-300 hover:text-cyan-100">
              Open project list
            </a>
          </p>
          <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs leading-5 text-amber-100/90">
            <input
              type="checkbox"
              checked={developmentProjectConfirmed}
              onChange={(event) => {
                setDevelopmentProjectConfirmed(event.target.checked);
                saveDevelopmentProjectConfirmation(event.target.checked);
              }}
              className="mt-1 accent-cyan-300"
            />
            I checked the Supabase dashboard and confirm this endpoint is the LabMind development/staging project.
          </label>
        </div>
      )}

      {status === "signed-out" && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <form onSubmit={handleAuth} className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setMode("sign-in")}
                className={"rounded-lg border px-3 py-2 text-xs transition " + (mode === "sign-in" ? "border-cyan-300/25 bg-cyan-300/10 text-cyan-100" : "border-slate-700 text-slate-400")}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => setMode("sign-up")}
                className={"rounded-lg border px-3 py-2 text-xs transition " + (mode === "sign-up" ? "border-cyan-300/25 bg-cyan-300/10 text-cyan-100" : "border-slate-700 text-slate-400")}
              >
                Create account
              </button>
            </div>
            <label className="block">
              <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="field-control"
                placeholder="name@institution.edu"
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Password</span>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="field-control"
                placeholder="At least 8 characters"
              />
            </label>
            <button
              type="submit"
              disabled={busy || !developmentProjectConfirmed}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-xs font-semibold text-slate-950 transition hover:bg-cyan-200 disabled:opacity-50"
            >
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : mode === "sign-in" ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
              {mode === "sign-in" ? "Sign in" : "Create account"}
            </button>
          </form>
          <div className="rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Before using cloud access</div>
            <p className="mt-2 text-xs leading-6 text-slate-500">
              The development project must have the LabMind research migrations applied.
              Email confirmation settings are controlled by that Supabase project&apos;s Auth configuration.
            </p>
          </div>
        </div>
      )}

      {status === "signed-in" && user && (
        <div className="mt-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">Signed in as</div>
              <div className="mt-1 text-sm font-medium text-white">{user.email ?? user.id}</div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busy}
              className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 transition hover:border-slate-500 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>

          {institutions.length > 0 ? (
            <>
              <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
              <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-300">
                <Building2 className="h-4 w-4" />
                Active institution
              </div>
              <select
                value={activeInstitutionId}
                onChange={(event) => selectInstitution(event.target.value)}
                className="field-control mt-3"
                aria-label="Select active institution"
              >
                {institutions.map((institution) => (
                  <option key={institution.id} value={institution.id}>
                    {institution.name} · {institution.role.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
              <div className="mt-2 text-[10px] text-slate-500">
                {institutions.length} active institution membership{institutions.length === 1 ? "" : "s"} found.
              </div>
              <div className="mt-4 border-t border-slate-800 pt-4">
                <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">
                  One-time research transfer
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleBackupLocalProjects}
                    disabled={backupBusy || !developmentProjectConfirmed || localProjects.length === 0}
                    className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-3 py-2 text-[10px] font-semibold text-slate-950 hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {backupBusy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <CloudOff className="h-3.5 w-3.5" />}
                    Back up {localProjects.length} local project{localProjects.length === 1 ? "" : "s"}
                  </button>
                  <button
                    type="button"
                    onClick={handleRestoreCloudProjects}
                    disabled={restoreBusy || !developmentProjectConfirmed}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-[10px] text-slate-300 hover:border-cyan-400/30 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {restoreBusy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Building2 className="h-3.5 w-3.5" />}
                    Load cloud projects
                  </button>
                </div>
                <p className="mt-2 text-[9px] leading-5 text-slate-600">
                  Backup is a one-time, repeatable upload of the current browser records. Edits are not automatically synchronized; run backup again after local changes.
                </p>
              </div>
              </div>
              <ResearchCollaborationManager institutionId={activeInstitutionId} />
            </>
          ) : (
            <form onSubmit={handleCreateInstitution} className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
              <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-cyan-300">
                <Building2 className="h-4 w-4" />
                Create your first institution
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Institution name</span>
                  <input
                    required
                    value={institutionName}
                    onChange={(event) => setInstitutionName(event.target.value)}
                    className="field-control"
                    placeholder="Institution or laboratory name"
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Institution type</span>
                  <select
                    value={institutionType}
                    onChange={(event) => setInstitutionType(event.target.value)}
                    className="field-control"
                  >
                    {INSTITUTION_TYPES.map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="submit"
                disabled={busy || !developmentProjectConfirmed}
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-xs font-semibold text-slate-950 hover:bg-cyan-200 disabled:opacity-50"
              >
                {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Building2 className="h-4 w-4" />}
                Create institution
              </button>
            </form>
          )}
        </div>
      )}

      {backupMessage && (
        <p role="status" className="mt-4 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
          {backupMessage}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-4 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
          {message}
        </p>
      )}
      <p className="mt-4 flex items-start gap-2 border-t border-slate-800 pt-3 text-[9px] leading-5 text-slate-600">
        <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" />
        Account and institution membership are separate from research-project cloud sync. The research portfolio below remains local in this build.
      </p>
    </section>
  );
}
