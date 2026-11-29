import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, ShieldCheck, LogOut } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { OtpInput } from "../components/OtpInput.jsx";

export function TotpVerifyPage({ admin, onAuthChange, onLogout }) {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (code.length !== 6) return;
    setError("");
    setSubmitting(true);
    try {
      await apiRequest("/api/auth/totp/verify", {
        method: "POST",
        body: { code },
      });
      await onAuthChange();
      navigate("/reports", { replace: true });
    } catch (err) {
      setError(err.message || "Invalid verification code.");
      setCode("");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    await apiRequest("/api/auth/logout", { method: "POST" }).catch(() => {});
    onLogout?.();
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-hl-deep flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-hl-border bg-white p-8 shadow-modal">
        <div className="text-center mb-6">
          <div className="mx-auto mb-3 h-14 w-14 overflow-hidden rounded-xl border border-hl-gold/40 bg-hl-deep">
            <img
              src="/logo.jpg"
              alt="Heathland Links"
              className="h-full w-full object-cover scale-[1.06]"
            />
          </div>
          <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">
            Two-Factor Verification
          </h1>
          <p className="mt-1 text-xs text-hl-secondary">
            Enter the 6-digit code from your authenticator app for{" "}
            <span className="font-mono text-hl-ink">{admin?.email}</span>.
          </p>
        </div>

        {error && (
          <div className="mb-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-hl-danger">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <OtpInput value={code} onChange={setCode} disabled={submitting} />

          <button
            type="submit"
            disabled={submitting || code.length !== 6}
            className="hl-btn-primary w-full py-2.5"
          >
            {submitting ? "Verifying..." : "Verify & Open Admin Panel"}
          </button>
        </form>

        <button
          type="button"
          onClick={handleCancel}
          className="mt-4 flex w-full items-center justify-center gap-1.5 text-xs text-hl-muted hover:text-hl-ink"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out and use another account
        </button>
      </div>
    </div>
  );
}
