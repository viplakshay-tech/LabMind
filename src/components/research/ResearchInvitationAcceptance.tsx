"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  LoaderCircle,
  LogIn,
  LogOut,
  ShieldCheck,
  UserPlus,
} from "lucide-react";

import { supabase, supabaseConfigured } from "@/lib/supabase";
import {
  getConfiguredSupabaseProjectRef,
  hasConfirmedDevelopmentProject,
  saveDevelopmentProjectConfirmation,
} from "@/lib/supabaseProjectGuard";

type AcceptedInvitation = {
  status: string;
  scope?: "institution" | "project";
  institution_id?: string;
  project_id?: string | null;
};

export default function ResearchInvitationAcceptance({
  token,
}: {
  token: string;
}) {
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);
  const [checking, setChecking] = useState(true);
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [developmentConfirmed, setDevelopmentConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [accepted, setAccepted] = useState<AcceptedInvitation | null>(null);

  const validToken = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token);

  useEffect(() => {
    let cancelled = false;

    if (!supabaseConfigured) {
      const timer = window.setTimeout(() => setChecking(false), 0);
      return () => window.clearTimeout(timer);
    }

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!cancelled) {
        setUser(session?.user ? { id: session.user.id, email: session.user.email } : null);
        setChecking(false);
      }
    });

    const timer = window.setTimeout(() => {
      setDevelopmentConfirmed(hasConfirmedDevelopmentProject());
      void supabase.auth.getSession().then(({ data: sessionData, error: sessionError }) => {
        if (cancelled) return;
        if (sessionError) setError(sessionError.message);
        setUser(sessionData.session?.user
          ? { id: sessionData.session.user.id, email: sessionData.session.user.email }
          : null);
        setChecking(false);
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      data.subscription.unsubscribe();
    };
  }, []);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!developmentConfirmed) {
      setError("Verify in the Supabase dashboard that this is the LabMind development/staging project before authenticating.");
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
        setMessage("Signed in. Check that the account email matches the invitation before accepting.");
      } else {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.href,
          },
        });
        if (authError) throw authError;

        if (data.session) {
          setMessage("Account created and signed in. You can now accept the invitation.");
        } else {
          setMessage("Account created. Confirm the email using the message from Supabase Auth, then return to this invitation link and sign in.");
        }
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function acceptInvitation() {
    if (!validToken || !user || !developmentConfirmed) return;

    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { data, error: acceptError } = await supabase.rpc("accept_research_invitation", {
        p_invitation_token: token,
      });
      if (acceptError) throw acceptError;

      const result = data as AcceptedInvitation;
      if (result?.status !== "accepted") {
        throw new Error("This invitation has expired. Ask the workspace administrator to create a new link.");
      }

      setAccepted(result);
      setMessage("Invitation accepted. Your workspace access is now active.");
    } catch (acceptError) {
      setError(acceptError instanceof Error ? acceptError.message : "Unable to accept this invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      setUser(null);
      setAccepted(null);
      setMessage("Signed out. Sign in using the invited email address.");
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : "Unable to sign out.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-[#070B12] px-4 py-10 text-white sm:px-6">
      <div className="mx-auto max-w-2xl">
        <div className="rounded-3xl border border-cyan-400/15 bg-gradient-to-br from-[#102331] via-[#0C1520] to-[#0A0E16] p-6 md:p-8">
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-cyan-300">
            <ShieldCheck className="h-4 w-4" />
            LabMind workspace access
          </div>

          {accepted ? (
            <div className="mt-5">
              <CheckCircle2 className="h-10 w-10 text-emerald-300" />
              <h1 className="mt-4 text-2xl font-semibold">Invitation accepted</h1>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                You have joined the {accepted.scope === "project" ? "research project" : "institution"} workspace using {user?.email}.
                Project access is limited to the role granted by the inviter.
              </p>
              <Link
                href={accepted.scope === "project" && accepted.project_id
                  ? "/research/" + encodeURIComponent(accepted.project_id)
                  : "/research"}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-xs font-semibold text-slate-950 hover:bg-cyan-200"
              >
                Open Research Workspace
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight">Accept an invitation</h1>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                Sign in or create an account using the exact email address the invitation was sent to. LabMind checks that email again inside the database before granting access.
              </p>

              {!validToken && (
                <p role="alert" className="mt-5 rounded-xl border border-rose-400/20 bg-rose-400/5 px-4 py-3 text-xs text-rose-200">
                  This invitation URL is missing a valid token. Ask the inviter to generate a new link.
                </p>
              )}

              <div className="mt-5 rounded-2xl border border-amber-400/15 bg-amber-400/5 p-4">
                <div className="flex items-center gap-2 text-[9px] font-mono uppercase tracking-wider text-amber-200">
                  <Building2 className="h-3.5 w-3.5" />
                  Verify environment
                </div>
                <div className="mt-2 text-xs text-slate-300">
                  Configured Supabase project ref: <code className="text-cyan-200">{getConfiguredSupabaseProjectRef()}</code>
                </div>
                <p className="mt-1 text-[10px] leading-5 text-slate-500">
                  Check the project name and environment in the Supabase dashboard. Do not accept invitations through a production endpoint unless that is explicitly intended.
                  <a href="https://supabase.com/dashboard/projects" target="_blank" rel="noreferrer" className="ml-1 text-cyan-300 hover:text-cyan-100">Open project list</a>
                </p>
                <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs leading-5 text-amber-100/90">
                  <input
                    type="checkbox"
                    checked={developmentConfirmed}
                    onChange={(event) => {
                      setDevelopmentConfirmed(event.target.checked);
                      saveDevelopmentProjectConfirmation(event.target.checked);
                    }}
                    className="mt-1 accent-cyan-300"
                  />
                  I verified that this endpoint belongs to the LabMind development/staging project.
                </label>
              </div>

              {checking && (
                <div className="mt-5 flex items-center gap-2 text-xs text-slate-500">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Checking Supabase session…
                </div>
              )}

              {!checking && !supabaseConfigured && (
                <p className="mt-5 rounded-xl border border-amber-400/15 bg-amber-400/5 px-4 py-3 text-xs text-amber-100/80">
                  Supabase is not configured in this environment. The invitation cannot be accepted until the verified development project is configured.
                </p>
              )}

              {!checking && supabaseConfigured && !user && validToken && (
                <div className="mt-5">
                  <div className="mb-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => setMode("sign-in")} className={"rounded-lg border px-3 py-2 text-xs " + (mode === "sign-in" ? "border-cyan-300/25 bg-cyan-300/10 text-cyan-100" : "border-slate-700 text-slate-400")}>Sign in</button>
                    <button type="button" onClick={() => setMode("sign-up")} className={"rounded-lg border px-3 py-2 text-xs " + (mode === "sign-up" ? "border-cyan-300/25 bg-cyan-300/10 text-cyan-100" : "border-slate-700 text-slate-400")}>Create account</button>
                  </div>
                  <form onSubmit={authenticate} className="space-y-3">
                    <label className="block">
                      <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Invited email address</span>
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
                      disabled={busy || !developmentConfirmed}
                      className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-xs font-semibold text-slate-950 hover:bg-cyan-200 disabled:opacity-40"
                    >
                      {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : mode === "sign-in" ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                      {mode === "sign-in" ? "Sign in with invited email" : "Create account"}
                    </button>
                  </form>
                </div>
              )}

              {!checking && user && validToken && (
                <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
                  <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">Currently signed in as</div>
                  <div className="mt-1 break-all text-sm font-medium text-white">{user.email ?? user.id}</div>
                  <p className="mt-2 text-[10px] leading-5 text-slate-500">
                    The database will reject acceptance if this email does not match the invitation recipient.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void acceptInvitation()}
                      disabled={busy || !developmentConfirmed}
                      className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-xs font-semibold text-slate-950 hover:bg-cyan-200 disabled:opacity-40"
                    >
                      {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                      Accept invitation
                    </button>
                    <button type="button" onClick={() => void signOut()} disabled={busy} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-3 text-xs text-slate-300 hover:border-slate-500 disabled:opacity-40">
                      <LogOut className="h-4 w-4" />
                      Switch account
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {message && (
            <p role="status" className="mt-4 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-4 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">
              {error}
            </p>
          )}
        </div>

        <p className="mt-4 text-center text-[10px] leading-5 text-slate-600">
          Invitation tokens are single-use and expire. The inviter must send the link to the invited email address through a separate channel.
        </p>
      </div>
    </main>
  );
}
