import React, { useCallback, useEffect, useState } from "react";
import { Search, Ban, CheckCircle2, Mail, Trash2, ShieldAlert } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { Modal } from "../components/Modal.jsx";
import { useToast } from "../components/Toast.jsx";

export function PeoplePage({ admin }) {
  const toast = useToast();
  const isOwner = admin?.role === "owner";

  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [blockTarget, setBlockTarget] = useState(null);
  const [blockReason, setBlockReason] = useState("");

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ filter, limit: "50" });
      if (q.trim()) qs.set("q", q.trim());
      const data = await apiRequest(`/api/users?${qs.toString()}`);
      setUsers(data.users || []);
      setTotal(data.total || 0);
    } catch (err) {
      toast.push(err.message || "Failed to load users", "error");
    } finally {
      setLoading(false);
    }
  }, [q, filter, toast]);

  useEffect(() => {
    const t = setTimeout(loadUsers, 180);
    return () => clearTimeout(t);
  }, [loadUsers]);

  const handleToggleBlock = async () => {
    if (!blockTarget) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/users/${blockTarget.id}/block`, {
        method: "POST",
        body: { blocked: !blockTarget.is_suspended, reason: blockReason },
      });
      toast.push(blockTarget.is_suspended ? "User unblocked." : "User blocked & sessions revoked.");
      setBlockTarget(null);
      setBlockReason("");
      loadUsers();
    } catch (err) {
      toast.push(err.message || "Action failed", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async (u) => {
    try {
      await apiRequest(`/api/users/${u.id}/resend-verification`, { method: "POST" });
      toast.push(`Verification email token generated for ${u.email}.`);
    } catch (err) {
      toast.push(err.message || "Could not resend verification", "error");
    }
  };

  const handlePermanentDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/users/${deleteTarget.id}`, {
        method: "DELETE",
        body: { confirmEmail, reason: deleteReason },
      });
      toast.push(`User ${deleteTarget.email} permanently deleted.`);
      setDeleteTarget(null);
      setConfirmEmail("");
      setDeleteReason("");
      loadUsers();
    } catch (err) {
      toast.push(err.message || "Could not delete user", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">People</h1>
        <p className="mt-1 text-sm text-hl-secondary">
          Search Heathland Links members, block or unblock accounts, resend verification emails, and
          permanently delete accounts (Owner only).
        </p>
      </div>

      <div className="hl-card p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[260px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-hl-muted" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, email, or user ID..."
            className="hl-input pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          {[
            { id: "all", label: `All (${total})` },
            { id: "active", label: "Active" },
            { id: "blocked", label: "Blocked" },
            { id: "unverified", label: "Unverified Email" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                filter === f.id
                  ? "bg-hl-green text-white"
                  : "bg-hl-ivory text-hl-secondary hover:bg-hl-ivory-deep"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="hl-card overflow-x-auto">
        {loading ? (
          <div className="p-10 text-center text-sm text-hl-secondary">Loading members...</div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center text-sm text-hl-muted">No matching members found.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-hl-border bg-hl-ivory/70 text-[11px] uppercase tracking-wider text-hl-secondary">
              <tr>
                <th className="px-5 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Email Verification</th>
                <th className="px-4 py-3 font-semibold">Joined</th>
                <th className="px-5 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hl-border">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-hl-ivory/40">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-hl-ink">{u.full_name}</div>
                    <div className="font-mono text-xs text-hl-muted">
                      {u.email} · ID #{u.id}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    {u.is_suspended ? (
                      <Badge tone="danger">Blocked</Badge>
                    ) : (
                      <Badge tone="green">Active</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    {u.email_verified ? (
                      <Badge tone="green">Verified</Badge>
                    ) : (
                      <Badge tone="gold">Unverified</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-hl-secondary">
                    {formatDateTime(u.created_at)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {!u.email_verified && (
                        <button
                          type="button"
                          onClick={() => handleResendVerification(u)}
                          className="hl-btn-ghost text-xs"
                          title="Resend verification email"
                        >
                          <Mail className="h-3.5 w-3.5" /> Resend Verify
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setBlockTarget(u);
                          setBlockReason("");
                        }}
                        className="hl-btn-ghost text-xs"
                      >
                        {u.is_suspended ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-hl-success" /> Unblock
                          </>
                        ) : (
                          <>
                            <Ban className="h-3.5 w-3.5 text-hl-warning" /> Block
                          </>
                        )}
                      </button>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteTarget(u);
                            setConfirmEmail("");
                            setDeleteReason("");
                          }}
                          className="hl-btn-ghost text-xs text-hl-danger hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Block / Unblock Modal */}
      <Modal
        open={Boolean(blockTarget)}
        onClose={() => !submitting && setBlockTarget(null)}
        title={blockTarget?.is_suspended ? "Unblock Member" : "Block Member"}
        subtitle={blockTarget ? `${blockTarget.full_name} (${blockTarget.email})` : ""}
        footer={
          <>
            <button
              type="button"
              onClick={() => setBlockTarget(null)}
              disabled={submitting}
              className="hl-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleToggleBlock}
              disabled={submitting}
              className={blockTarget?.is_suspended ? "hl-btn-primary" : "hl-btn-danger"}
            >
              {submitting ? "Updating..." : blockTarget?.is_suspended ? "Unblock User" : "Block User"}
            </button>
          </>
        }
      >
        <p className="text-sm text-hl-secondary mb-3">
          {blockTarget?.is_suspended
            ? "Restores the member's access to Heathland Links."
            : "Blocks the member and revokes all active app sessions immediately."}
        </p>
        <input
          type="text"
          value={blockReason}
          onChange={(e) => setBlockReason(e.target.value)}
          placeholder="Reason (recorded in Audit Log)..."
          className="hl-input"
        />
      </Modal>

      {/* Owner-Only Permanent Delete Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !submitting && setDeleteTarget(null)}
        title="Permanently Delete User (Owner Only)"
        subtitle={deleteTarget ? `${deleteTarget.full_name} · ${deleteTarget.email}` : ""}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={submitting}
              className="hl-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handlePermanentDelete}
              disabled={
                submitting ||
                confirmEmail.trim().toLowerCase() !== (deleteTarget?.email || "").toLowerCase()
              }
              className="hl-btn-danger"
            >
              <Trash2 className="h-4 w-4" />
              {submitting ? "Deleting..." : "Permanently Delete Account"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-hl-danger">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              This action permanently deletes the member&apos;s account and associated activity. It
              cannot be undone. All historical Audit Log entries remain intact and immutable.
            </span>
          </div>
          <div>
            <label className="block text-xs font-medium text-hl-secondary mb-1">
              Type <span className="font-mono font-semibold text-hl-ink">{deleteTarget?.email}</span>{" "}
              to confirm
            </label>
            <input
              type="text"
              value={confirmEmail}
              onChange={(e) => setConfirmEmail(e.target.value)}
              placeholder={deleteTarget?.email}
              className="hl-input font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-hl-secondary mb-1">
              Reason (recorded in Audit Log)
            </label>
            <input
              type="text"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="e.g., GDPR erasure request / repeated policy violation"
              className="hl-input"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
