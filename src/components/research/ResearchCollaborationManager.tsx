"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Building2,
  Check,
  Clipboard,
  LoaderCircle,
  MailPlus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";

import { supabase, supabaseConfigured } from "@/lib/supabase";
import {
  getConfiguredSupabaseProjectRef,
  hasConfirmedDevelopmentProject,
  saveDevelopmentProjectConfirmation,
} from "@/lib/supabaseProjectGuard";

type InvitationRow = {
  invitation_id: string;
  invitee_email: string;
  invitation_scope: "institution" | "project";
  role: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
};

type ProjectMemberRow = {
  id: string;
  user_id: string;
  role: "owner" | "editor" | "reviewer" | "viewer";
  created_at: string;
};

type CreateInvitationRow = {
  invitation_id: string;
  invitation_token: string;
  expires_at: string;
};

const INSTITUTION_ROLES = [
  ["researcher", "Researcher"],
  ["student", "Student"],
  ["faculty", "Faculty"],
  ["technician", "Technician"],
  ["auditor", "Auditor"],
  ["department_admin", "Department administrator"],
  ["external_collaborator", "External collaborator"],
  ["institution_admin", "Institution administrator"],
] as const;

const PROJECT_ROLES = [
  ["editor", "Editor"],
  ["reviewer", "Reviewer"],
  ["viewer", "Viewer"],
] as const;

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
}

function readableRole(value: string): string {
  return value.replaceAll("_", " ");
}

export default function ResearchCollaborationManager({
  institutionId,
  projectId,
}: {
  institutionId?: string;
  projectId?: string;
}) {
  const isProjectScope = Boolean(projectId);
  const [loading, setLoading] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [isInstitutionOwner, setIsInstitutionOwner] = useState(false);
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [members, setMembers] = useState<ProjectMemberRow[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState(isProjectScope ? "reviewer" : "researcher");
  const [expiryHours, setExpiryHours] = useState("168");
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState("");
  const [developmentConfirmed, setDevelopmentConfirmed] = useState(false);
  const [inviteLink, setInviteLink] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadWorkspace() {
      setLoading(true);
      setError("");

      if (!supabaseConfigured) {
        if (!cancelled) {
          setSignedIn(false);
          setCanManage(false);
          setLoading(false);
          setError("Supabase is not configured in this environment.");
        }
        return;
      }

      const sessionResult = await supabase.auth.getSession();
      if (sessionResult.error) {
        if (!cancelled) {
          setLoading(false);
          setError(sessionResult.error.message);
        }
        return;
      }

      if (!sessionResult.data.session?.user) {
        if (!cancelled) {
          setSignedIn(false);
          setCanManage(false);
          setLoading(false);
        }
        return;
      }

      if (!cancelled) setSignedIn(true);

      let manager = false;
      let owner = false;

      if (projectId) {
        const access = await supabase.rpc("can_manage_research_project", {
          target_project_id: projectId,
        });
        if (access.error) {
          if (!cancelled) {
            setLoading(false);
            setError(access.error.message);
          }
          return;
        }
        manager = access.data === true;

        const membersResult = await supabase
          .from("research_project_members")
          .select("id, user_id, role, created_at")
          .eq("project_id", projectId)
          .order("created_at", { ascending: true });

        if (membersResult.error) {
          if (!cancelled) {
            setLoading(false);
            setError(membersResult.error.message);
          }
          return;
        }
        if (!cancelled) {
          setMembers((membersResult.data ?? []) as ProjectMemberRow[]);
        }
      } else if (institutionId) {
        const [adminResult, ownerResult] = await Promise.all([
          supabase.rpc("is_institution_admin", {
            target_institution_id: institutionId,
          }),
          supabase.rpc("is_institution_owner", {
            target_institution_id: institutionId,
          }),
        ]);

        if (adminResult.error || ownerResult.error) {
          if (!cancelled) {
            setLoading(false);
            setError(adminResult.error?.message ?? ownerResult.error?.message ?? "Unable to verify institution permissions.");
          }
          return;
        }
        manager = adminResult.data === true;
        owner = ownerResult.data === true;
      }

      if (!cancelled) {
        setCanManage(manager);
        setIsInstitutionOwner(owner);
      }

      if (manager) {
        const invitationResult = await supabase.rpc("list_research_invitations", {
          p_institution_id: projectId ? null : institutionId,
          p_project_id: projectId ?? null,
        });

        if (invitationResult.error) {
          if (!cancelled) {
            setLoading(false);
            setError(invitationResult.error.message);
          }
          return;
        }

        if (!cancelled) {
          setInvitations((invitationResult.data ?? []) as InvitationRow[]);
        }
      } else if (!cancelled) {
        setInvitations([]);
      }

      if (!cancelled) setLoading(false);
    }

    const timer = window.setTimeout(() => {
      setDevelopmentConfirmed(hasConfirmedDevelopmentProject());
      void loadWorkspace();
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [institutionId, projectId, reloadKey]);

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !developmentConfirmed || !inviteEmail.trim()) return;

    setBusy(true);
    setError("");
    setNotice("");
    setInviteLink("");

    try {
      const { data, error: createError } = await supabase.rpc("create_research_invitation", {
        p_institution_id: projectId ? null : institutionId,
        p_project_id: projectId ?? null,
        p_invitee_email: inviteEmail.trim(),
        p_role: inviteRole,
        p_expires_in_hours: Number(expiryHours),
      });

      if (createError) throw createError;

      const created = (Array.isArray(data) ? data[0] : data) as CreateInvitationRow | null;
      if (!created?.invitation_token) {
        throw new Error("The invitation was created but the one-time token was not returned. Refresh the list and check before retrying.");
      }

      const url = new URL("/invite", window.location.origin);
      url.searchParams.set("token", created.invitation_token);
      setInviteLink(url.toString());
      setInviteEmail("");
      setNotice("Invitation link created. This token is shown only once; copy it now and send it only to the intended email address.");

      const row: InvitationRow = {
        invitation_id: created.invitation_id,
        invitee_email: inviteEmail.trim().toLowerCase(),
        invitation_scope: projectId ? "project" : "institution",
        role: inviteRole,
        status: "pending",
        created_at: new Date().toISOString(),
        expires_at: created.expires_at,
        accepted_at: null,
      };
      setInvitations((current) => [row, ...current]);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create the invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function copyInviteLink() {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setNotice("Invitation link copied. Share it only with the invited email address.");
    } catch {
      setError("Clipboard access was blocked. Select and copy the invitation URL from the field.");
    }
  }

  async function revokeInvitation(invitationId: string) {
    if (!canManage || !developmentConfirmed) return;
    setRevokingId(invitationId);
    setError("");
    setNotice("");

    try {
      const { data, error: revokeError } = await supabase.rpc("revoke_research_invitation", {
        p_invitation_id: invitationId,
      });
      if (revokeError) throw revokeError;
      if (data !== true) {
        setNotice("This invitation was already accepted, revoked, or expired.");
      } else {
        setInvitations((current) =>
          current.map((item) =>
            item.invitation_id === invitationId ? { ...item, status: "revoked" } : item,
          ),
        );
        setNotice("Invitation revoked. Its token can no longer be accepted.");
      }
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Unable to revoke the invitation.");
    } finally {
      setRevokingId("");
    }
  }

  async function changeProjectRole(member: ProjectMemberRow, role: string) {
    if (!projectId || !canManage || !developmentConfirmed || member.role === "owner") return;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const { data, error: updateError } = await supabase
        .from("research_project_members")
        .update({ role })
        .eq("id", member.id)
        .select("id")
        .maybeSingle();

      if (updateError) throw updateError;
      if (!data) throw new Error("The role was not changed. Your session may not have permission to manage this collaborator.");
      setMembers((current) =>
        current.map((item) => item.id === member.id ? { ...item, role: role as ProjectMemberRow["role"] } : item),
      );
      setNotice("Project role updated.");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Unable to update the project role.");
    } finally {
      setBusy(false);
    }
  }

  async function removeProjectMember(member: ProjectMemberRow) {
    if (!projectId || !canManage || !developmentConfirmed || member.role === "owner") return;
    if (!window.confirm("Remove this collaborator from the research project? Their institution membership is not removed.")) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const { data, error: removeError } = await supabase
        .from("research_project_members")
        .delete()
        .eq("id", member.id)
        .select("id")
        .maybeSingle();

      if (removeError) throw removeError;
      if (!data) throw new Error("The collaborator was not removed. Refresh the member list and check the access policy.");
      setMembers((current) => current.filter((item) => item.id !== member.id));
      setNotice("Project access removed. Institution membership was left unchanged.");
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Unable to remove the collaborator.");
    } finally {
      setBusy(false);
    }
  }

  const roleOptions = isProjectScope
    ? PROJECT_ROLES
    : INSTITUTION_ROLES.filter(([value]) => value !== "institution_admin" || isInstitutionOwner);

  return (
    <section className="mt-5 rounded-3xl border border-slate-800 bg-[#0B111A] p-5 md:p-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-cyan-300">
            {isProjectScope ? <Users className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}
            Collaboration controls
          </div>
          <h3 className="mt-2 text-lg font-semibold text-white">
            {isProjectScope ? "Project collaborators" : "Institution invitations"}
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-6 text-slate-500">
            {isProjectScope
              ? "Invite researchers by email, review project roles, and remove project access without changing their institution membership."
              : "Invite people into this institution with a role. The recipient must authenticate using the invited email address."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-700 px-3 py-2 text-[10px] text-slate-300 hover:border-cyan-400/30 disabled:opacity-50"
        >
          <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} />
          Refresh
        </button>
      </div>

      {!supabaseConfigured && (
        <p className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-200">
          Supabase is not configured. Collaboration controls are unavailable until a development project is verified and configured.
        </p>
      )}

      {supabaseConfigured && !signedIn && !loading && (
        <p className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-200">
          Sign in to the verified development project to view or manage collaborators.
        </p>
      )}

      {loading && (
        <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          Loading collaboration access…
        </div>
      )}

      {signedIn && isProjectScope && members.length > 0 && (
        <div className="mt-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">
              Current project members · {members.length}
            </div>
            {canManage && <span className="text-[9px] text-emerald-300">Management access</span>}
          </div>
          <div className="space-y-2">
            {members.map((member) => (
              <div key={member.id} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 p-3 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-200" title={member.user_id}>
                    User {member.user_id.slice(0, 8)}…{member.user_id.slice(-4)}
                    {member.role === "owner" && <span className="ml-2 text-[9px] text-amber-300">Project owner</span>}
                  </div>
                  <div className="mt-1 text-[9px] text-slate-600">Added {formatDate(member.created_at)}</div>
                </div>
                <div className="flex items-center gap-2">
                  {canManage && member.role !== "owner" ? (
                    <>
                      <select
                        aria-label={"Role for " + member.user_id}
                        value={member.role}
                        disabled={!developmentConfirmed || busy}
                        onChange={(event) => void changeProjectRole(member, event.target.value)}
                        className="rounded-lg border border-slate-700 bg-[#0A111B] px-3 py-2 text-[10px] text-slate-200 disabled:opacity-50"
                      >
                        {PROJECT_ROLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      <button
                        type="button"
                        aria-label={"Remove collaborator " + member.user_id}
                        title="Remove project access"
                        disabled={!developmentConfirmed || busy}
                        onClick={() => void removeProjectMember(member)}
                        className="rounded-lg border border-rose-400/20 p-2 text-rose-300 hover:bg-rose-400/5 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className="rounded-full border border-slate-700 px-3 py-1.5 text-[9px] uppercase tracking-wider text-slate-400">
                      {readableRole(member.role)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {signedIn && canManage && (
        <>
          <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
            <div className="flex items-center gap-2 text-[9px] font-mono uppercase tracking-wider text-cyan-300">
              <MailPlus className="h-3.5 w-3.5" />
              Create an invitation
            </div>

            <div className="mt-3 rounded-xl border border-amber-400/15 bg-amber-400/5 p-3">
              <div className="text-[9px] font-mono uppercase tracking-wider text-amber-200">
                Verify configured project before changing access
              </div>
              <div className="mt-1 text-[10px] text-slate-300">
                Project ref: <code className="text-cyan-200">{getConfiguredSupabaseProjectRef()}</code>
              </div>
              <label className="mt-2 flex cursor-pointer items-start gap-2 text-[10px] leading-5 text-amber-100/80">
                <input
                  type="checkbox"
                  checked={developmentConfirmed}
                  onChange={(event) => {
                    setDevelopmentConfirmed(event.target.checked);
                    saveDevelopmentProjectConfirmation(event.target.checked);
                  }}
                  className="mt-1 accent-cyan-300"
                />
                I verified this is the LabMind development/staging project in the Supabase dashboard.
              </label>
            </div>

            <form onSubmit={createInvitation} className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_220px_150px_auto]">
              <label className="block">
                <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Invitee email</span>
                <input
                  type="email"
                  required
                  maxLength={254}
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  className="field-control"
                  placeholder="researcher@institution.edu"
                />
              </label>
              <label className="block">
                <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Role</span>
                <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value)} className="field-control">
                  {roleOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Expires in</span>
                <select value={expiryHours} onChange={(event) => setExpiryHours(event.target.value)} className="field-control">
                  <option value="24">24 hours</option>
                  <option value="168">7 days</option>
                  <option value="336">14 days</option>
                  <option value="720">30 days</option>
                </select>
              </label>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={busy || !developmentConfirmed}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-xs font-semibold text-slate-950 hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <MailPlus className="h-4 w-4" />}
                  Generate link
                </button>
              </div>
            </form>

            {inviteLink && (
              <div className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3">
                <div className="flex items-center gap-2 text-[9px] font-mono uppercase tracking-wider text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  One-time invitation token
                </div>
                <p className="mt-1 text-[10px] leading-5 text-slate-400">
                  This full link is shown only now. Store or send it securely to the invited email address; it cannot be retrieved from the invitation list.
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input readOnly value={inviteLink} onFocus={(event) => event.currentTarget.select()} className="field-control min-w-0 flex-1 text-[10px]" aria-label="Invitation URL" />
                  <button type="button" onClick={() => void copyInviteLink()} className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-400/25 px-3 py-2 text-xs text-emerald-200 hover:bg-emerald-400/5">
                    <Clipboard className="h-3.5 w-3.5" />
                    Copy link
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-5">
            <div className="mb-3 text-[9px] font-mono uppercase tracking-wider text-slate-500">
              Invitation history · {invitations.length}
            </div>
            {invitations.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center text-xs text-slate-600">
                No invitations have been created for this workspace.
              </p>
            ) : (
              <div className="space-y-2">
                {invitations.map((invitation) => (
                  <div key={invitation.invitation_id} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/35 p-3 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <div className="break-all text-xs font-medium text-slate-200">{invitation.invitee_email}</div>
                      <div className="mt-1 text-[9px] text-slate-500">
                        {readableRole(invitation.role)} · expires {formatDate(invitation.expires_at)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={"rounded-full border px-2.5 py-1 text-[9px] uppercase tracking-wider " + (invitation.status === "accepted" ? "border-emerald-400/20 text-emerald-300" : invitation.status === "pending" ? "border-amber-400/20 text-amber-300" : "border-slate-700 text-slate-500")}>
                        {invitation.status}
                      </span>
                      {invitation.status === "pending" && (
                        <button
                          type="button"
                          disabled={!developmentConfirmed || revokingId === invitation.invitation_id}
                          onClick={() => void revokeInvitation(invitation.invitation_id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/20 px-2.5 py-1.5 text-[9px] text-rose-300 hover:bg-rose-400/5 disabled:opacity-40"
                        >
                          {revokingId === invitation.invitation_id ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {signedIn && !canManage && !loading && (
        <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/35 px-3 py-3 text-xs text-slate-500">
          {isProjectScope
            ? "You can view project membership, but only the project owner or institution administrator can issue invitations or change collaborator roles."
            : "Only the institution owner or an institution administrator can issue institution invitations."}
        </p>
      )}

      {notice && (
        <p role="status" className="mt-4 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
          <Check className="mr-1 inline h-3.5 w-3.5" />
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}
    </section>
  );
}
