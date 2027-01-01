import React, { useCallback, useEffect, useState, useRef } from "react";
import { CheckCircle2, XCircle, ShieldCheck, AlertTriangle, ExternalLink, Download } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { Modal } from "../components/Modal.jsx";
import { useToast } from "../components/Toast.jsx";
import { Pagination, PAGE_SIZE } from "../components/Pagination.jsx";

export function ClaimsPage({ onCountsChanged }) {
  const toast = useToast();
  const [status, setStatus] = useState("pending");
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  // Only the newest request may fill the list.
  const latest = useRef(0);

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectAction, setRejectAction] = useState("reject");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadClaims = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const data = await apiRequest(`/api/club-claims?status=${status}&page=${page}&limit=${PAGE_SIZE}`);
      if (request !== latest.current) return;
      const lastPage = Math.max(1, Math.ceil((data.total || 0) / PAGE_SIZE));
      if (page > lastPage) setPage(lastPage);
      setTotal(data.total || 0);
      setClaims(data.claims || []);
    } catch (err) {
      toast.push(err.message || "Failed to load club claims", "error");
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [status, page, toast]);

  useEffect(() => {
    loadClaims();
  }, [loadClaims]);

  const [approvingId, setApprovingId] = useState(null);

  const handleApprove = async (claim) => {
    if (approvingId) return;
    if (!window.confirm(`Approve club claim #${claim.id} for "${claim.formatted_course_label}"?`)) {
      return;
    }
    setApprovingId(claim.id);
    try {
      await apiRequest(`/api/club-claims/${claim.id}`, {
        method: "PATCH",
        body: { action: "approve" },
      });
      toast.push("Club claim approved.");
      loadClaims();
      onCountsChanged?.();
    } catch (err) {
      toast.push(err.message || "Approval failed", "error");
    } finally {
      setApprovingId(null);
    }
  };

  const handleRejectOrRevoke = async () => {
    if (!rejectTarget || !reason.trim()) {
      toast.push("Please provide a reason.", "error");
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/api/club-claims/${rejectTarget.id}`, {
        method: "PATCH",
        body: { action: rejectAction, rejectionReason: reason },
      });
      toast.push(rejectAction === "revoke" ? "Claim revoked." : "Claim rejected.", "info");
      setRejectTarget(null);
      setReason("");
      loadClaims();
      onCountsChanged?.();
    } catch (err) {
      toast.push(err.message || "Action failed", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Club Claims</h1>
          <p className="mt-1 text-sm text-hl-secondary">
            Verify official golf club ownership claims. Domain matching highlights whether the
            claimant&apos;s email matches the club&apos;s official website domain.
          </p>
        </div>
        <a href={`/api/club-claims/export?${new URLSearchParams({ status })}`} className="hl-btn-secondary text-xs" download>
          <Download className="h-3.5 w-3.5" /> Export CSV
        </a>
      </div>

      <div className="hl-card p-4 mb-5 flex items-center gap-2">
        {[
          { id: "pending", label: "Pending Review" },
          { id: "approved", label: "Approved" },
          { id: "rejected", label: "Rejected" },
          { id: "all", label: "All Claims" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setStatus(tab.id);
              setPage(1);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              status === tab.id
                ? "bg-hl-green text-white"
                : "bg-hl-ivory text-hl-secondary hover:bg-hl-ivory-deep"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="hl-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-hl-secondary">Loading club claims...</div>
        ) : claims.length === 0 ? (
          <div className="p-12 text-center">
            <div className="font-serif italic text-xl text-hl-ink">No claims in this view</div>
            <p className="mt-1 text-xs text-hl-muted">All club claim requests are up to date.</p>
          </div>
        ) : (
          <div className="divide-y divide-hl-border">
            {claims.map((c) => {
              const isPending = c.status === "pending" || c.status === "under_review";
              return (
                <div
                  key={c.id}
                  className="flex flex-wrap items-start justify-between gap-4 p-5 hover:bg-hl-ivory/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          c.status === "approved"
                            ? "green"
                            : c.status === "rejected" || c.status === "revoked"
                              ? "danger"
                              : "gold"
                        }
                      >
                        {c.status}
                      </Badge>
                      {c.domain_matches ? (
                        <Badge tone="green">
                          <ShieldCheck className="h-3 w-3" /> Official Domain Match
                        </Badge>
                      ) : (
                        <Badge tone="gold">
                          <AlertTriangle className="h-3 w-3" /> Manual Verification Needed
                        </Badge>
                      )}
                      <span className="font-mono text-[11px] text-hl-muted">Claim #{c.id}</span>
                    </div>

                    <h3 className="mt-2 text-sm font-semibold text-hl-ink">
                      {c.formatted_course_label}
                    </h3>

                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs text-hl-secondary">
                      <div>
                        Contact: <strong className="text-hl-ink">{c.contact_name}</strong>
                        {c.contact_role ? ` (${c.contact_role})` : ""}
                      </div>
                      <div>
                        Email: <span className="font-mono text-hl-ink">{c.contact_email}</span>
                      </div>
                      {c.contact_phone && <div>Phone: {c.contact_phone}</div>}
                      {/^https?:\/\//i.test(String(c.club_website || "").trim()) && (
                        <div>
                          Club Site:{" "}
                          <a
                            href={c.club_website.trim()}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-hl-green underline"
                          >
                            {c.club_website_domain || c.club_website}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )}
                    </div>

                    {c.notes && (
                      <p className="mt-2 rounded-lg bg-hl-ivory/80 px-3 py-2 text-xs text-hl-secondary">
                        {c.notes}
                      </p>
                    )}
                    {c.rejection_reason && (
                      <p className="mt-2 text-xs text-hl-danger">
                        Reason: {c.rejection_reason}
                      </p>
                    )}
                    <div className="mt-2 text-[11px] text-hl-muted">
                      Submitted {formatDateTime(c.created_at)}
                      {c.reviewed_at ? ` · Reviewed ${formatDateTime(c.reviewed_at)}` : ""}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isPending && (
                      <>
                        <button
                          type="button"
                          disabled={approvingId === c.id}
                          onClick={() => handleApprove(c)}
                          className="hl-btn-primary text-xs px-3 py-1.5"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> {approvingId === c.id ? "Approving..." : "Approve"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectTarget(c);
                            setRejectAction("reject");
                            setReason("");
                          }}
                          className="hl-btn-danger text-xs px-3 py-1.5"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </button>
                      </>
                    )}
                    {c.status === "approved" && (
                      <button
                        type="button"
                        onClick={() => {
                          setRejectTarget(c);
                          setRejectAction("revoke");
                          setReason("");
                        }}
                        className="hl-btn-secondary text-xs px-3 py-1.5"
                      >
                        Revoke Claim
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <Pagination page={page} total={total} onPage={setPage} disabled={loading} />

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => !submitting && setRejectTarget(null)}
        title={rejectAction === "revoke" ? "Revoke Club Claim" : "Reject Club Claim"}
        subtitle={rejectTarget?.formatted_course_label}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              disabled={submitting}
              className="hl-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleRejectOrRevoke}
              disabled={submitting || !reason.trim()}
              className="hl-btn-danger"
            >
              {submitting ? "Saving..." : rejectAction === "revoke" ? "Revoke Claim" : "Reject Claim"}
            </button>
          </>
        }
      >
        <label className="block text-xs font-medium text-hl-secondary mb-1.5">
          Required reason (saved in Audit Log)
        </label>
        <textarea
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Explain why this claim could not be verified..."
          className="hl-input"
        />
      </Modal>
    </div>
  );
}
