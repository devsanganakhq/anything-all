import { useEffect, useState } from "react";
import {
  APP_SCHEME_URL,
  IOS_APP_STORE_URL,
  ANDROID_PLAY_STORE_URL,
} from "@/components/share/storeLinks";

export default function VerifyEmailPage() {
  const [status, setStatus] = useState("loading"); // loading | verified | error
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    if (!token) {
      setStatus("error");
      setMessage("Missing verification token.");
      return;
    }

    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.ok) {
          throw new Error(data.error || "Invalid or expired verification link.");
        }
        setStatus("verified");
      })
      .catch((err) => {
        setStatus("error");
        setMessage(err?.message || "Invalid or expired verification link.");
      });
  }, []);

  return (
    <div style={pageStyle}>
      <div style={cardStyle}>
        <p style={brandLabel}>HEATHLAND LINKS</p>

        {status === "loading" && (
          <>
            <h1 style={heading}>Verifying Email</h1>
            <p style={subText}>Confirming your email address…</p>
          </>
        )}

        {status === "verified" && (
          <div style={{ textAlign: "center" }}>
            <h1 style={heading}>Email Verified</h1>
            <div style={iconRing}>
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#1B3828"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </div>
            <p style={{ ...subText, color: "#1B3828", fontWeight: 600 }}>
              Your email address has been verified.
            </p>
            <p style={{ ...subText, marginBottom: 28 }}>
              You&apos;re all set — return to the Heathland Links app to
              continue tracking your courses and rounds.
            </p>
            <a href={APP_SCHEME_URL} style={greenBtn}>
              OPEN HEATHLAND LINKS APP
            </a>
            <div
              style={{
                marginTop: 28,
                paddingTop: 20,
                borderTop: "1px solid #E3DED5",
              }}
            >
              <p style={{ fontSize: 12, color: "#5a6e61", marginBottom: 12, marginTop: 0 }}>
                Need to download the app?
              </p>
              <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
                <a href={IOS_APP_STORE_URL} target="_blank" rel="noopener noreferrer" style={storeBtn}>
                  App Store
                </a>
                <a href={ANDROID_PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" style={storeBtn}>
                  Google Play
                </a>
              </div>
            </div>
          </div>
        )}

        {status === "error" && (
          <div style={{ textAlign: "center" }}>
            <h1 style={heading}>Verification Failed</h1>
            <div
              style={{
                ...iconRing,
                borderColor: "#c0392b",
                background: "rgba(192,57,43,0.07)",
              }}
            >
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#c0392b"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="m15 9-6 6" />
                <path d="m9 9 6 6" />
              </svg>
            </div>
            <p style={{ ...subText, marginBottom: 24 }}>{message}</p>
            <a href={APP_SCHEME_URL} style={greenBtn}>
              OPEN HEATHLAND LINKS APP
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

const pageStyle = {
  minHeight: "100vh",
  background: "#091811",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "24px 16px",
  fontFamily: "system-ui, -apple-system, sans-serif",
};

const cardStyle = {
  width: "100%",
  maxWidth: 420,
  background: "#F5F1EB",
  borderRadius: 12,
  padding: "40px 32px",
  boxShadow: "0 8px 40px rgba(0,0,0,0.35)",
};

const brandLabel = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: 3,
  color: "#1B3828",
  textAlign: "center",
  marginBottom: 4,
  textTransform: "uppercase",
};

const heading = {
  fontSize: 24,
  fontWeight: 300,
  fontStyle: "italic",
  color: "#1B3828",
  textAlign: "center",
  marginBottom: 12,
};

const subText = {
  fontSize: 14,
  color: "#5a6e61",
  textAlign: "center",
  lineHeight: 1.6,
  marginBottom: 12,
};

const iconRing = {
  width: 64,
  height: 64,
  borderRadius: "50%",
  background: "rgba(27,56,40,0.07)",
  border: "1.5px solid rgba(27,56,40,0.15)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  margin: "0 auto 20px",
};

const greenBtn = {
  display: "inline-block",
  background: "#1B3828",
  color: "#F5F1EB",
  padding: "14px 32px",
  borderRadius: 50,
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: 2,
  textDecoration: "none",
};

const storeBtn = {
  display: "inline-block",
  background: "transparent",
  color: "#1B3828",
  border: "1.5px solid #1B3828",
  padding: "10px 20px",
  borderRadius: 50,
  fontSize: 12,
  fontWeight: 600,
  textDecoration: "none",
};
