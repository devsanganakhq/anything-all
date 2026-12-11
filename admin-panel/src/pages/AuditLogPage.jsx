import React, { useCallback, useEffect, useState } from "react";
import { Lock, Search, ChevronDown, ChevronRight, Download } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";
import { Badge } from "../components/Badge.jsx";
import { useToast } from "../components/Toast.jsx";
import { Pagination, PAGE_SIZE } from "../components/Pagination.jsx";

function DiffInspector({ prev, next }) {
  const [raw, setRaw] = useState(false);
  const pObj = prev && typeof prev === "object" ? prev : null;
  const nObj = next && typeof next === "object" ? next : null;
  const keys = Array.from(new Set([...Object.keys(pObj || {}), ...Object.keys(nObj || {})]));

  return (
    <div className="rounded-xl border border-hl-border bg-hl-ivory/60 p-4">
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-hl-secondary">
          Change Diff (Before → After)
        </span>
        <button
          type="button"
          onClick={() => setRaw((v) => !v)}
          className="text-xs text-hl-green underline"
        >
          {raw ? "Field View" : "Raw JSON"}
        </button>
      </div>
      {raw || keys.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
          <pre className="overflow-auto rounded-lg border border-hl-border bg-white p-3 text-hl-secondary">
            {JSON.stringify(prev ?? null, null, 2)}
          </pre>
          <pre className="overflow-auto rounded-lg border border-hl-border bg-white p-3 text-hl-ink">
            {JSON.stringify(next ?? null, null, 2)}
          </pre>
        </div>
      ) : (
        <div className="divide-y divide-hl-border rounded-lg border border-hl-border bg-white text-xs">
          {keys.map((k) => (
            <div key={k} className="grid grid-cols-12 gap-2 px-3 py-2 font-mono">
              <div className="col-span-3 font-semibold text-hl-ink truncate">{k}</div>
              <div className="col-span-4 text-hl-danger/80 break-all">
                {pObj && k in pObj ? JSON.stringify(pObj[k]) : "—"}
              </div>
              <div className="col-span-1 text-center text-hl-muted">→</div>
              <div className="col-span-4 text-hl-success break-all">
                {nObj && k in nObj ? JSON.stringify(nObj[k]) : "—"}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AuditLogPage({ admin }) {
  const toast = useToast();
  const isOwner = admin?.role === "owner";

  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState({});
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (q.trim()) qs.set("q", q.trim());
      if (role) qs.set("role", role);
      const data = await apiRequest(`/api/audit-log?${qs.toString()}`);
      setLogs(data.entries || data.logs || []);
      setTotal(data.total || 0);
    } catch (err) {
      toast.push(err.message || "Failed to load audit log", "error");
    } finally {
      setLoading(false);
    }
  }, [q, role, page, toast]);

  useEffect(() => {
    const t = setTimeout(loadLogs, 180);
    return () => clearTimeout(t);
  }, [loadLogs]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-serif italic text-3xl font-semibold text-hl-ink">Audit Log</h1>
            <Badge tone="forest">
              <Lock className="h-3 w-3" /> Append-Only · Immutable
            </Badge>
          </div>
          <p className="mt-1 text-sm text-hl-secondary">
            Tamper-proof governance ledger enforced at the PostgreSQL trigger level. Entries cannot
            be edited or deleted by any admin.
          </p>
        </div>

        {isOwner && (
          <a href="/api/audit-log/export" className="hl-btn-secondary text-xs" download>
            <Download className="h-3.5 w-3.5" /> Export CSV (Owner)
          </a>
        )}
      </div>

      <div className="hl-card p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[260px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-hl-muted" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search action, actor email, target ID, reason..."
            className="hl-input pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          {[
            { id: "", label: `All (${total})` },
            { id: "owner", label: "Owner Actions" },
            { id: "editor", label: "Editor Actions" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setRole(f.id);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                role === f.id
                  ? "bg-hl-green text-white"
                  : "bg-hl-ivory text-hl-secondary hover:bg-hl-ivory-deep"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="hl-card overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-hl-secondary">Loading audit ledger...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-hl-muted">No audit entries found.</div>
        ) : (
          <div className="divide-y divide-hl-border">
            {logs.map((row) => {
              const isOpen = Boolean(expanded[row.id]);
              return (
                <div key={row.id} className="hover:bg-hl-ivory/35">
                  <button
                    type="button"
                    onClick={() =>
                      setExpanded((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                    }
                    className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 text-hl-muted shrink-0" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-hl-muted shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="font-mono text-xs font-semibold text-hl-ink">
                            {row.action}
                          </code>
                          <Badge tone={row.actor_role === "owner" ? "gold" : "neutral"}>
                            {row.actor_role}
                          </Badge>
                          {row.target_type && (
                            <span className="font-mono text-[11px] text-hl-muted">
                              {row.target_type}
                              {row.target_id ? `#${row.target_id}` : ""}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-hl-secondary truncate">
                          by <span className="font-mono">{row.actor_email}</span>
                          {row.reason ? ` · "${row.reason}"` : ""}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono text-[11px] text-hl-muted">
                      <div>{formatDateTime(row.created_at)}</div>
                      {row.ip_address && <div>{row.ip_address}</div>}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-12 pb-4">
                      <DiffInspector prev={row.previous_value} next={row.new_value} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <Pagination page={page} total={total} onPage={setPage} disabled={loading} />
    </div>
  );
}
