import React, { useEffect, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  Inbox,
  ShieldAlert,
  Award,
  Flag,
  MessagesSquare,
  Upload,
  ListOrdered,
  Users,
  UserCog,
  ScrollText,
  LogOut,
  ShieldCheck,
  Image as ImageIcon,
  LayoutGrid,
} from "lucide-react";
import { apiRequest } from "../lib/api.js";

/**
 * Private Admin Panel Shell.
 * Strictly scoped to the 3 approved navigation groups (OPERATIONS, CATALOGUE, GOVERNANCE).
 * Analytics, overview dashboard, announcements, club portal, club payments, and premium controls
 * are explicitly excluded.
 */
export function Shell({ admin, onLogout, children, countsVersion = 0 }) {
  const navigate = useNavigate();
  const [counts, setCounts] = useState({ reportsOpen: 0, moderationOpen: 0, claimsPending: 0 });
  const isOwner = admin?.role === "owner";

  useEffect(() => {
    let active = true;
    apiRequest("/api/counts")
      .then((data) => {
        if (active) setCounts(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [countsVersion]);

  const handleSignOut = async () => {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    onLogout?.();
    navigate("/login", { replace: true });
  };

  const groups = [
    {
      label: "OPERATIONS",
      items: [
        { to: "/reports", label: "Reports Inbox", icon: Inbox, badge: counts.reportsOpen },
        {
          to: "/moderation",
          label: "Moderation Queue",
          icon: ShieldAlert,
          badge: counts.moderationOpen,
        },
        { to: "/claims", label: "Club Claims", icon: Award, badge: counts.claimsPending },
      ],
    },
    {
      label: "CATALOGUE",
      items: [
        { to: "/courses", label: "Courses & Clubs", icon: Flag },
        { to: "/bulk-upload", label: "Bulk Upload", icon: Upload },
        { to: "/lists", label: "Lists & Rankings", icon: ListOrdered },
        { to: "/explore-grids", label: "Explore Grids", icon: LayoutGrid },
        { to: "/communities", label: "Communities", icon: MessagesSquare },
        ...(isOwner ? [{ to: "/branding", label: "Branding", icon: ImageIcon }] : []),
      ],
    },
    {
      label: "GOVERNANCE",
      items: [
        { to: "/people", label: "People", icon: Users },
        ...(isOwner ? [{ to: "/team", label: "Team & Invites", icon: UserCog }] : []),
        { to: "/audit-log", label: "Audit Log", icon: ScrollText },
      ],
    },
  ];

  return (
    <div className="flex min-h-screen bg-hl-ivory text-hl-ink">
      {/* Left Navigation Rail */}
      <aside className="fixed inset-y-0 left-0 z-30 flex w-64 flex-col bg-hl-deep text-[#E8E4DC] border-r border-white/5">
        <div className="px-5 py-5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-hl-gold/35 bg-hl-deep">
              <img
                src="/hl-logo.jpg"
                alt="Heathland Links"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <div className="font-serif italic text-xl leading-none text-white tracking-wide">
                Heathland Links
              </div>
              <div className="mt-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-hl-gold">
                <ShieldCheck className="h-3 w-3" /> Private Admin
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {groups.map((group) => (
            <div key={group.label}>
              <div className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8E9E93]">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) =>
                        `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                          isActive
                            ? "bg-hl-green text-white border-l-2 border-hl-gold pl-2.5"
                            : "text-[#CFD7D1] hover:bg-hl-rail hover:text-white"
                        }`
                      }
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 opacity-85" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge > 0 && (
                        <span className="rounded-full bg-hl-gold/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-hl-gold">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 p-4 bg-hl-rail/70">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-white">{admin?.full_name}</div>
              <div className="truncate text-xs text-[#9AA99F]">{admin?.email}</div>
            </div>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                isOwner
                  ? "bg-hl-gold/20 text-hl-gold border border-hl-gold/40"
                  : "bg-white/10 text-[#CFD7D1]"
              }`}
            >
              {admin?.role}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#CFD7D1] hover:bg-white/10 hover:text-white transition"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="ml-64 flex-1 min-w-0">
        <div className="mx-auto max-w-[1360px] px-8 py-7">{children}</div>
      </main>
    </div>
  );
}
