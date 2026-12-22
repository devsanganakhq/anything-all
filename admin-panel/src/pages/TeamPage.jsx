import React, { useCallback, useEffect, useState } from "react";
import {
  UserPlus,
  ShieldAlert,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Ban,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { Modal } from "../components/Modal.jsx";
import { useToast } from "../components/Toast.jsx";

export function TeamPage({ admin }) {
  const toast = useToast();
  const isOwner = admin?.role === "owner";

  const [admins, setAdmins] = useState([]);
  const [invites, setInvites] = useState([]);
  const [viewerIsMain, setViewerIsMain] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [loading, setLoading] = useState(true);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState("editor");
  const [generatedLink, setGeneratedLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadTeam = useCallback(async () => {
    if (!isOwner) return;
    setLoading(true);
    try {
      const data = await apiRequest("/api/admins");
      setAdmins(data.admins || []);
      setInvites(data.invites || []);
      setViewerIsMain(Boolean(data.viewerIsMain));
    } catch (err) {
      toast.push(err.message || "Failed to load admin team", "error");
    } finally {
      setLoading(false);
    }
  }, [isOwner, toast]);

  useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  // Direct URL visit by Editor -> explicit 403 Owner Access Required screen
  if (!isOwner) {
    return (
      <div className="hl-card max-w-lg mx-auto mt-16 p-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-hl-danger">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="font-serif italic text-2xl font-semibold text-hl-ink">
          403 · Owner Access Required
        </h1>
        <p className="mt-2 text-sm text-hl-secondary">
          Managing admin team members, roles, invites, and 2FA resets is restricted to{" "}
          <strong className="text-hl-ink">Owner</strong> accounts.
        </p>
      </div>
    );
  }

  const handleCreateInvite = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const data = await apiRequest("/api/admins/invites", {
        method: "POST",
        body: { email: inviteEmail, fullName: inviteName, role: inviteRole },
      });
      setGeneratedLink(data.inviteUrl);
      toast.push(
        data.emailSent
          ? "Invitation emailed. The link below also works once, for 48 hours."
          : "No email was sent. Copy the single-use link below and send it yourself.",
      );
      loadTeam();
    } catch (err) {
      toast.push(err.message || "Could not create invite", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedLink) return;
    await navigator.clipboard.writeText(generatedLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRoleChange = async (target, nextRole) => {
    try {
      await apiRequest(`/api/admins/${target.id}/role`, {
        method: "PATCH",
        body: { role: nextRole },
      });
      toast.push(`${target.full_name} updated to ${nextRole}.`);
      loadTeam();
    } catch (err) {
      toast.push(err.message || "Could not update role", "error");
    }
  };

  const handleStatusChange = async (target, nextStatus) => {
    try {
      await apiRequest(`/api/admins/${target.id}/status`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      toast.push(`Admin ${nextStatus === "disabled" ? "disabled" : "reactivated"}.`);
      loadTeam();
    } catch (err) {
      toast.push(err.message || "Could not update status", "error");
    }
  };

  const handleResetTotp = async (target) => {
    if (!window.confirm(`Reset 2FA for ${target.email}? Their sessions will be revoked immediately.`)) {
      return;
    }
    try {
      await apiRequest(`/api/admins/${target.id}/reset-totp`, { method: "POST" });
      toast.push("2FA reset. User must re-enroll on next login.");
      loadTeam();
    } catch (err) {
      toast.push(err.message || "Could not reset 2FA", "error");
    }
  };

  const handleDeleteAdmin = async () => {
    setDeleting(true);
    try {
      await apiRequest(`/api/admins/${deleteTarget.id}`, { method: "DELETE", body: { confirmEmail } });
      toast.push(`${deleteTarget.email} deleted.`);
      setDeleteTarget(null);
      loadTeam();
    } catch (err) {
      toast.push(err.message || "Could not delete the account", "error");
    } finally {
      setDeleting(false);
    }
  };
  const unused = invites.filter(
    (i) => !i.accepted_at && (i.revoked_at || new Date(i.expires_at).getTime() <= Date.now()),
  ).length;

  const handleClearUnused = async () => {
    if (!window.confirm(`Remove ${unused} expired or revoked invitation${unused === 1 ? "" : "s"} from the list?`)) return;
    try {
      const res = await apiRequest("/api/admins/invites", { method: "DELETE" });
      toast.push(`${res.removed} removed.`, "info");
      loadTeam();
    } catch (err) {
      toast.push(err.message || "Could not clear invitations", "error");
    }
  };

  const handleRevokeInvite = async (inv) => {
    try {
      const res = await apiRequest(`/api/admins/invites/${inv.id}`, { method: "DELETE" });
      toast.push(res.removed ? "Invitation removed from the list." : "Invite revoked.", "info");
      loadTeam();
    } catch (err) {
      toast.push(err.message || "Could not revoke invite", "error");
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Team & Invites</h1>
          <p className="mt-1 text-sm text-hl-secondary">
            Owner-only access control. Invite new Owners or Editors via single-use 48-hour links,
            manage roles, and reset mandatory 2FA.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setInviteOpen(true);
            setInviteEmail("");
            setInviteName("");
            setInviteRole("editor");
            setGeneratedLink("");
          }}
          className="hl-btn-primary"
        >
          <UserPlus className="h-4 w-4" /> Invite Admin
        </button>
      </div>

      {/* Active Admin Accounts */}
      <div className="hl-card overflow-x-auto mb-6">
        <div className="border-b border-hl-border bg-hl-ivory/70 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-hl-secondary">
          Admin Accounts ({admins.length})
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-hl-secondary">Loading team...</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-hl-border text-[11px] uppercase tracking-wider text-hl-muted">
              <tr>
                <th className="px-4 py-3">Admin</th>
                <th className="px-3 py-3">Role</th>
                <th className="px-3 py-3">2FA</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Last Login</th>
                <th className="px-4 py-3 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hl-border">
              {admins.map((a) => {
                const isSelf = a.id === admin.id;
                return (
                  <tr key={a.id} className="hover:bg-hl-ivory/40">
                    <td className="px-4 py-3">
                      <div className="font-medium text-hl-ink">
                        {a.full_name} {isSelf && <span className="text-xs text-hl-muted">(You)</span>}
                        {a.is_main && <span className="ml-1 text-xs font-semibold text-hl-gold">Main admin</span>}
                      </div>
                      <div className="font-mono text-xs text-hl-muted">{a.email}</div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={a.role === "owner" ? "gold" : "green"}>{a.role}</Badge>
                    </td>
                    <td className="px-3 py-3">
                      {a.totp_enabled ? (
                        <Badge tone="green">Enrolled</Badge>
                      ) : (
                        <Badge tone="gold">Pending</Badge>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={a.status === "active" ? "green" : "danger"}>{a.status}</Badge>
                    </td>
                    <td className="px-3 py-3 text-xs text-hl-secondary whitespace-nowrap">
                      {formatDateTime(a.last_login_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!isSelf && !a.is_main && (
                        <div className="inline-flex flex-wrap justify-end items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleRoleChange(a, a.role === "owner" ? "editor" : "owner")
                            }
                            className="hl-btn-ghost text-xs px-2 py-1"
                          >
                            Make {a.role === "owner" ? "Editor" : "Owner"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResetTotp(a)}
                            className="hl-btn-ghost text-xs px-2 py-1"
                            title="Reset 2FA"
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Reset 2FA
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleStatusChange(a, a.status === "active" ? "disabled" : "active")
                            }
                            className="hl-btn-ghost text-xs px-2 py-1"
                          >
                            {a.status === "active" ? (
                              <>
                                <Ban className="h-3.5 w-3.5" /> Disable
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" /> Enable
                              </>
                            )}
                          </button>
                          {viewerIsMain && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTarget(a);
                                setConfirmEmail("");
                              }}
                              className="hl-btn-ghost text-xs px-2 py-1 text-hl-danger hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Invites Ledger */}
      <div className="hl-card overflow-x-auto">
        <div className="flex items-center justify-between gap-3 border-b border-hl-border bg-hl-ivory/70 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-hl-secondary">
          <span>Invitations ({invites.length})</span>
          {viewerIsMain && unused > 0 && (
            <button type="button" onClick={handleClearUnused} className="hl-btn-secondary text-xs normal-case tracking-normal text-hl-danger">
              <Trash2 className="h-3.5 w-3.5" /> Clear {unused} expired or revoked
            </button>
          )}
        </div>
        {invites.length === 0 ? (
          <div className="p-8 text-center text-xs text-hl-muted">No invitations created yet.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-hl-border text-[11px] uppercase tracking-wider text-hl-muted">
              <tr>
                <th className="px-5 py-3">Invitee</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3">Expires</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hl-border">
              {invites.map((inv) => {
                const expired = new Date(inv.expires_at).getTime() <= Date.now();
                const state = inv.revoked_at
                  ? "revoked"
                  : inv.accepted_at
                    ? "accepted"
                    : expired
                      ? "expired"
                      : "pending";
                return (
                  <tr key={inv.id} className="hover:bg-hl-ivory/40">
                    <td className="px-5 py-3">
                      <div className="font-mono text-xs text-hl-ink">{inv.email}</div>
                      {inv.full_name && <div className="text-xs text-hl-muted">{inv.full_name}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={inv.role === "owner" ? "gold" : "green"}>{inv.role}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          state === "accepted"
                            ? "green"
                            : state === "pending"
                              ? "gold"
                              : "danger"
                        }
                      >
                        {state}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-hl-secondary">
                      {formatDateTime(inv.expires_at)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {state !== "pending" && viewerIsMain && (
                        <button type="button" onClick={() => handleRevokeInvite(inv)} className="hl-btn-ghost text-xs text-hl-danger">
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </button>
                      )}
                      {state === "pending" && (
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv)}
                          className="hl-btn-ghost text-xs text-hl-danger"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete admin account?"
        subtitle={deleteTarget ? `${deleteTarget.full_name} · ${deleteTarget.role}` : ""}
        footer={
          <>
            <button type="button" onClick={() => setDeleteTarget(null)} disabled={deleting} className="hl-btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteAdmin}
              disabled={deleting || confirmEmail.trim().toLowerCase() !== (deleteTarget?.email || "").toLowerCase()}
              className="hl-btn-danger disabled:opacity-40"
            >
              {deleting ? "Deleting..." : "Delete account"}
            </button>
          </>
        }
      >
        <p className="mb-3 text-sm text-hl-secondary">
          They are signed out and can no longer use the admin panel. This cannot be undone. What they did stays in the
          Audit Log. To come back they need a new invitation.
        </p>
        <label className="mb-1 block text-xs font-medium text-hl-secondary">
          Type <span className="font-mono font-semibold text-hl-ink">{deleteTarget?.email}</span> to confirm
        </label>
        <input type="text" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} className="hl-input" />
      </Modal>

      {/* Create Invite Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => !submitting && setInviteOpen(false)}
        title="Invite New Admin"
        subtitle="Generates a single-use 48-hour onboarding link with mandatory 2FA enrollment."
        footer={
          generatedLink ? (
            <button type="button" onClick={() => setInviteOpen(false)} className="hl-btn-primary">
              Done
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                disabled={submitting}
                className="hl-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateInvite}
                disabled={submitting || !inviteEmail.trim()}
                className="hl-btn-primary"
              >
                {submitting ? "Generating..." : "Generate Invite Link"}
              </button>
            </>
          )
        }
      >
        {generatedLink ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-hl-success">
              Copy and send this private invite link securely. For security, it will not be shown
              again.
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-hl-border bg-hl-ivory p-2.5">
              <code className="flex-1 break-all font-mono text-xs text-hl-ink">{generatedLink}</code>
              <button type="button" onClick={handleCopy} className="hl-btn-secondary text-xs shrink-0">
                {copied ? <Check className="h-3.5 w-3.5 text-hl-success" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateInvite} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Admin Email *</label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="editor@heathlandlinks.com"
                className="hl-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Full Name</label>
              <input
                type="text"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Jane Smith"
                className="hl-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1">Role *</label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="hl-input"
              >
                <option value="editor">Editor (Operational access; no Team or Delete User)</option>
                <option value="owner">Owner (Full access including Team & Permanent Delete)</option>
              </select>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
