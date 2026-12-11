import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, Copy, Check, ShieldCheck } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { OtpInput } from "../components/OtpInput.jsx";

/**
 * Mandatory First-Time TOTP 2FA Enrollment Screen.
 * Zero skip option — every admin must scan QR and confirm a valid 6-digit code.
 */
export function TotpSetupPage({ admin, onAuthChange }) {
  const navigate = useNavigate();
  const [setupData, setSetupData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest("/api/auth/totp/setup", { method: "POST" })
      .then((data) => {
        if (active) setSetupData(data);
      })
      .catch((err) => {
        if (active) setError(err.message || "Unable to initialize 2FA setup.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCopySecret = async () => {
    if (!setupData?.secret) return;
    await navigator.clipboard.writeText(setupData.secret);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (code.length !== 6) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setError("");
    setVerifying(true);
    try {
      await apiRequest("/api/auth/totp/verify", {
        method: "POST",
        body: { code },
      });
      await onAuthChange();
      navigate("/reports", { replace: true });
    } catch (err) {
      setError(err.message || "Verification failed.");
      setCode("");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen bg-hl-deep flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-hl-border bg-white p-8 shadow-modal">
        <div className="mb-5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-hl-gold">
            <ShieldCheck className="h-3.5 w-3.5" /> Mandatory Two-Factor Enrollment
          </div>
          <h1 className="mt-1 font-serif italic text-3xl font-semibold text-hl-ink">
            Set Up Authenticator App
          </h1>
          <p className="mt-1 text-xs text-hl-secondary">
            Scan this QR code with Google Authenticator, 1Password, or Authy for{" "}
            <span className="font-mono text-hl-ink">{admin?.email}</span>. 2FA cannot be skipped.
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-hl-danger">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-sm text-hl-secondary">
            Generating cryptographic 2FA secret...
          </div>
        ) : (
          <form onSubmit={handleVerify} className="space-y-6">
            {setupData?.qrDataUrl && (
              <div className="flex flex-col items-center rounded-xl border border-hl-border bg-hl-ivory/60 p-5">
                <img
                  src={setupData.qrDataUrl}
                  alt="TOTP QR Code"
                  className="h-48 w-48 rounded-lg border border-hl-border bg-white p-2"
                />
                <div className="mt-4 w-full">
                  <div className="text-[11px] font-medium text-hl-secondary mb-1 text-center">
                    Manual Setup Key
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-hl-border bg-white px-3 py-2">
                    <code className="font-mono text-xs tracking-wider text-hl-ink break-all">
                      {setupData.secret}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopySecret}
                      className="shrink-0 rounded-md p-1.5 text-hl-secondary hover:bg-hl-ivory hover:text-hl-ink"
                      title="Copy secret key"
                    >
                      {copied ? <Check className="h-4 w-4 text-hl-success" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-center text-xs font-medium text-hl-secondary mb-3">
                Enter the 6-digit code shown in your authenticator app
              </label>
              <OtpInput value={code} onChange={setCode} disabled={verifying} />
            </div>

            <button
              type="submit"
              disabled={verifying || code.length !== 6}
              className="hl-btn-primary w-full py-2.5"
            >
              <ShieldCheck className="h-4 w-4" />
              {verifying ? "Confirming 2FA..." : "Confirm & Enable 2FA"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
