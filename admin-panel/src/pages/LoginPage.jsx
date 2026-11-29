import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, ShieldCheck, AlertCircle } from "lucide-react";
import { apiRequest } from "../lib/api.js";

export function LoginPage({ onAuthChange }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const data = await apiRequest("/api/auth/login", {
        method: "POST",
        body: { email, password },
      });
      await onAuthChange();
      if (data.requiresTotpSetup) {
        navigate("/2fa/setup", { replace: true });
      } else {
        navigate("/2fa/verify", { replace: true });
      }
    } catch (err) {
      setError(err.message || "Sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-hl-deep flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="mx-auto mb-3.5 h-24 w-24 overflow-hidden rounded-2xl border border-hl-gold/40 bg-hl-deep shadow-modal">
            <img
              src="/logo.jpg"
              alt="Heathland Links"
              className="h-full w-full object-cover scale-[1.05]"
            />
          </div>
          <h1 className="font-serif italic text-3xl text-white tracking-wide">Heathland Links</h1>
          <p className="mt-1.5 text-xs uppercase tracking-[0.2em] text-hl-gold font-semibold">
            Private Administration Console
          </p>
        </div>

        <div className="rounded-2xl border border-hl-border bg-white p-8 shadow-modal">
          <div className="mb-6">
            <h2 className="font-serif italic text-2xl font-semibold text-hl-ink">Sign in</h2>
            <p className="mt-1 text-xs text-hl-secondary">
              Invite-only access. Authenticator 2FA is mandatory on every sign-in.
            </p>
          </div>

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-hl-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1.5">
                Admin Email
              </label>
              <input
                type="email"
                required
                autoFocus
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@heathlandlinks.com"
                className="hl-input"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-hl-secondary mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="hl-input"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="hl-btn-primary w-full py-2.5 mt-2"
            >
              <Lock className="h-4 w-4" />
              {submitting ? "Verifying credentials..." : "Continue to 2FA"}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-hl-border pt-4 text-[11px] text-hl-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-hl-green" />
            <span>No public registration. Contact an Owner for an invite link.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
