import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, KeyRound } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { Badge } from "../components/Badge.jsx";

export function InvitePage({ onAuthChange }) {
  const { token } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState(null);
  const [loadError, setLoadError] = useState("");

  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest(`/api/auth/invite-info?token=${encodeURIComponent(token || "")}`)
      .then((data) => {
        if (!active) return;
        setInvite(data);
        setFullName(data.full_name || "");
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.message || "Invitation link is invalid or expired.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError("");
    if (password !== confirmPassword) {
      setSubmitError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest("/api/auth/accept-invite", {
        method: "POST",
        body: { token, fullName, password },
      });
      await onAuthChange();
      navigate("/2fa/setup", { replace: true });
    } catch (err) {
      setSubmitError(err.message || "Unable to accept invitation.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-hl-deep flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-hl-border bg-white p-8 shadow-modal">
        <div className="mb-6 flex items-center gap-3.5">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-hl-gold/40 bg-hl-deep">
            <img
              src="/logo.jpg"
              alt="Heathland Links"
              className="h-full w-full object-cover scale-[1.06]"
            />
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-hl-gold">
              Heathland Links · Admin Invite
            </div>
            <h1 className="mt-0.5 font-serif italic text-3xl font-semibold text-hl-ink leading-tight">
              Activate Admin Account
            </h1>
          </div>
        </div>

        {loading ? (
          <div className="py-8 text-center text-sm text-hl-secondary">Validating invitation...</div>
        ) : loadError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-hl-danger flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Invitation Unavailable</div>
              <p className="mt-1 text-xs">{loadError}</p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="rounded-xl border border-hl-border bg-hl-ivory/70 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-hl-secondary">Invited Email</span>
                <span className="font-mono font-medium text-hl-ink">{invite.email}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-hl-secondary">Assigned Role</span>
                <Badge tone={invite.role === "owner" ? "gold" : "green"}>
                  {invite.role.toUpperCase()}
                </Badge>
              </div>
            </div>

            {submitError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-hl-danger">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1.5">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="hl-input"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1.5">
                Password (min 12 chars, upper/lower/number/symbol)
              </label>
              <input
                type="password"
                required
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="hl-input"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1.5">
                Confirm Password
              </label>
              <input
                type="password"
                required
                minLength={12}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="hl-input"
              />
            </div>

            <div className="flex items-center gap-2 rounded-lg bg-emerald-50/70 border border-emerald-200 px-3 py-2 text-[11px] text-hl-success">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Next step: Mandatory Authenticator App (2FA) enrollment.</span>
            </div>

            <button type="submit" disabled={submitting} className="hl-btn-primary w-full py-2.5">
              <KeyRound className="h-4 w-4" />
              {submitting ? "Creating account..." : "Activate & Set Up 2FA"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
