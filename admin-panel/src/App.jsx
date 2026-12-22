import React, { useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { apiRequest } from "./lib/api.js";
import { ToastProvider } from "./components/Toast.jsx";
import { Shell } from "./components/Shell.jsx";
import { LoginPage } from "./pages/LoginPage.jsx";
import { InvitePage } from "./pages/InvitePage.jsx";
import { TotpSetupPage } from "./pages/TotpSetupPage.jsx";
import { TotpVerifyPage } from "./pages/TotpVerifyPage.jsx";
import { ReportsPage } from "./pages/ReportsPage.jsx";
import { CoursesPage } from "./pages/CoursesPage.jsx";
import { BulkUploadPage } from "./pages/BulkUploadPage.jsx";
import { ListsPage } from "./pages/ListsPage.jsx";
import { ModerationPage } from "./pages/ModerationPage.jsx";
import { PeoplePage } from "./pages/PeoplePage.jsx";
import { ClaimsPage } from "./pages/ClaimsPage.jsx";
import { CommunitiesPage } from "./pages/CommunitiesPage.jsx";
import { TeamPage } from "./pages/TeamPage.jsx";
import { AuditLogPage } from "./pages/AuditLogPage.jsx";
import { BrandingPage } from "./pages/BrandingPage.jsx";
import { ExploreGridsPage } from "./pages/ExploreGridsPage.jsx";

export default function App() {
  const [auth, setAuth] = useState({ loading: true, authenticated: false });
  const [countsVersion, setCountsVersion] = useState(0);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await apiRequest("/api/auth/me");
      setAuth({ loading: false, ...data });
    } catch {
      setAuth({ loading: false, authenticated: false });
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const bumpCounts = useCallback(() => setCountsVersion((v) => v + 1), []);

  const handleLogout = useCallback(() => {
    setAuth({ loading: false, authenticated: false });
  }, []);

  if (auth.loading) {
    return (
      <div className="min-h-screen bg-hl-deep flex items-center justify-center text-hl-gold font-serif italic text-xl">
        Loading Heathland Links Admin...
      </div>
    );
  }

  const isFullyVerified = auth.authenticated && auth.twoFactorVerified;

  const Protected = ({ children }) => {
    if (!auth.authenticated) return <Navigate to="/login" replace />;
    if (auth.requiresTotpSetup) return <Navigate to="/2fa/setup" replace />;
    if (!auth.twoFactorVerified) return <Navigate to="/2fa/verify" replace />;
    return (
      <Shell admin={auth.admin} onLogout={handleLogout} countsVersion={countsVersion}>
        {children}
      </Shell>
    );
  };

  return (
    <ToastProvider>
      <Routes>
        {/* Auth & Mandatory 2FA Routes */}
        <Route
          path="/login"
          element={isFullyVerified ? <Navigate to="/reports" replace /> : <LoginPage onAuthChange={refreshAuth} />}
        />
        <Route path="/invite/:token" element={<InvitePage onAuthChange={refreshAuth} />} />
        <Route
          path="/2fa/setup"
          element={
            !auth.authenticated ? (
              <Navigate to="/login" replace />
            ) : isFullyVerified ? (
              <Navigate to="/reports" replace />
            ) : (
              <TotpSetupPage admin={auth.admin} onAuthChange={refreshAuth} />
            )
          }
        />
        <Route
          path="/2fa/verify"
          element={
            !auth.authenticated ? (
              <Navigate to="/login" replace />
            ) : auth.requiresTotpSetup ? (
              <Navigate to="/2fa/setup" replace />
            ) : isFullyVerified ? (
              <Navigate to="/reports" replace />
            ) : (
              <TotpVerifyPage
                admin={auth.admin}
                onAuthChange={refreshAuth}
                onLogout={handleLogout}
              />
            )
          }
        />

        {/* Default Landing Route: Reports Inbox (no overview/analytics dashboard) */}
        <Route path="/" element={<Navigate to="/reports" replace />} />

        {/* OPERATIONS */}
        <Route
          path="/reports"
          element={
            <Protected>
              <ReportsPage onCountsChanged={bumpCounts} />
            </Protected>
          }
        />
        <Route
          path="/moderation"
          element={
            <Protected>
              <ModerationPage onCountsChanged={bumpCounts} />
            </Protected>
          }
        />
        <Route
          path="/claims"
          element={
            <Protected>
              <ClaimsPage onCountsChanged={bumpCounts} />
            </Protected>
          }
        />

        {/* CATALOGUE */}
        <Route
          path="/courses"
          element={
            <Protected>
              <CoursesPage />
            </Protected>
          }
        />
        <Route
          path="/bulk-upload"
          element={
            <Protected>
              <BulkUploadPage />
            </Protected>
          }
        />
        <Route
          path="/lists"
          element={
            <Protected>
              <ListsPage admin={auth.admin} />
            </Protected>
          }
        />

        <Route
          path="/communities"
          element={
            <Protected>
              <CommunitiesPage admin={auth.admin} />
            </Protected>
          }
        />

        <Route
          path="/explore-grids"
          element={
            <Protected>
              <ExploreGridsPage />
            </Protected>
          }
        />

        <Route
          path="/branding"
          element={
            <Protected>
              {auth.admin?.role === "owner" ? <BrandingPage /> : <Navigate to="/reports" replace />}
            </Protected>
          }
        />

        {/* GOVERNANCE */}
        <Route
          path="/people"
          element={
            <Protected>
              <PeoplePage admin={auth.admin} />
            </Protected>
          }
        />
        <Route
          path="/team"
          element={
            <Protected>
              <TeamPage admin={auth.admin} />
            </Protected>
          }
        />
        <Route
          path="/audit-log"
          element={
            <Protected>
              <AuditLogPage admin={auth.admin} />
            </Protected>
          }
        />

        {/* Catch-all redirects to Reports Inbox (never exposes out-of-scope routes) */}
        <Route path="*" element={<Navigate to="/reports" replace />} />
      </Routes>
    </ToastProvider>
  );
}
