"use client";

import { useState } from "react";
import { apiRequest, formatDateTime, formatINR } from "@/lib/api";

export default function ApprovalsPanel({ projectId, approvals, role, lang, t, onChanged }) {
  const isBuilder = role === "builder";
  const isClient = role === "client";

  const [form, setForm] = useState({ title: "", description: "", cost_impact: "" });
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function handleCreate(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/approvals`, {
        method: "POST",
        body: {
          title: form.title.trim(),
          description: form.description.trim(),
          cost_impact: Number(form.cost_impact || 0),
        },
      });
      setForm({ title: "", description: "", cost_impact: "" });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDecide(id, decision) {
    setErr("");
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/approvals/${id}/decide`, {
        method: "POST",
        body: { decision, decision_note: notes[id] || "" },
      });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {err && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {err}
        </div>
      )}

      {isBuilder && (
        <form onSubmit={handleCreate} className="card space-y-3 border-amber-200 p-5">
          <h2 className="text-base font-bold text-slate-900">{t.requestApprovalTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder={t.approvalTitleLabel}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="input-field"
            />
            <input
              type="number"
              step="1"
              placeholder={t.costImpactLabel}
              value={form.cost_impact}
              onChange={(e) => setForm({ ...form, cost_impact: e.target.value })}
              className="input-field"
            />
            <textarea
              rows={2}
              placeholder={t.approvalDescLabel}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="input-field sm:col-span-2"
            />
          </div>
          <button type="submit" disabled={busy} className="btn-primary">
            {t.submitApproval}
          </button>
        </form>
      )}

      {approvals.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">{t.noApprovalsYet}</div>
      ) : (
        <div className="space-y-3">
          {approvals.map((a) => {
            const badgeClass =
              a.status === "approved"
                ? "bg-emerald-100 text-emerald-800"
                : a.status === "rejected"
                ? "bg-red-100 text-red-800"
                : "bg-amber-100 text-amber-900";
            return (
              <article key={a.id} className="card space-y-2.5 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{a.title}</h3>
                    {a.description && <p className="mt-1 text-sm text-slate-600">{a.description}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {Number(a.cost_impact) > 0 ? `+${formatINR(a.cost_impact)}` : formatINR(a.cost_impact)}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>
                      {a.status === "approved" ? t.approved : a.status === "rejected" ? t.rejected : t.pending}
                    </span>
                  </div>
                </div>

                {a.decided_at && (
                  <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    {t.decidedBy}: <b>{a.decided_by_name || "Client"}</b> · {formatDateTime(a.decided_at, lang)}
                    {a.decision_note && <> — "{a.decision_note}"</>}
                  </p>
                )}

                {isClient && a.status === "pending" && (
                  <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                    <input
                      placeholder={t.decisionNotePlaceholder}
                      value={notes[a.id] || ""}
                      onChange={(e) => setNotes((p) => ({ ...p, [a.id]: e.target.value }))}
                      className="input-field"
                    />
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecide(a.id, "approved")}
                        className="btn-primary min-h-[40px]"
                      >
                        {t.approveChange}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecide(a.id, "rejected")}
                        className="btn-secondary min-h-[40px] text-red-700"
                      >
                        {t.rejectChange}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
