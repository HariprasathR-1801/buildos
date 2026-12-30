"use client";

import { useState } from "react";
import { apiRequest, formatDate, formatINR } from "@/lib/api";

export default function InvoicesPanel({ projectId, invoices, role, lang, t, onChanged }) {
  const isBuilder = role === "builder";
  const [form, setForm] = useState({ milestone: "", amount: "", due_date: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function handleCreate(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/invoices`, {
        method: "POST",
        body: {
          milestone: form.milestone.trim(),
          amount: Number(form.amount || 0),
          due_date: form.due_date || null,
        },
      });
      setForm({ milestone: "", amount: "", due_date: "" });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStatus(id, status) {
    setErr("");
    try {
      await apiRequest(`/projects/${projectId}/invoices/${id}`, {
        method: "PATCH",
        body: { status },
      });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  const totalBilled = invoices.reduce((s, i) => s + Number(i.amount || 0), 0);
  const totalPaid = invoices
    .filter((i) => i.status === "paid")
    .reduce((s, i) => s + Number(i.amount || 0), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <p className="text-xs text-slate-500">{t.totalBilled}</p>
          <p className="mt-1 text-xl font-bold text-slate-900">{formatINR(totalBilled)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-slate-500">{t.totalPaid}</p>
          <p className="mt-1 text-xl font-bold text-emerald-700">{formatINR(totalPaid)}</p>
        </div>
      </div>

      {err && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {err}
        </div>
      )}

      {isBuilder && (
        <form onSubmit={handleCreate} className="card grid gap-2 border-amber-200 p-5 sm:grid-cols-4">
          <input
            required
            placeholder={t.milestoneLabel}
            value={form.milestone}
            onChange={(e) => setForm({ ...form, milestone: e.target.value })}
            className="input-field sm:col-span-2"
          />
          <input
            required
            type="number"
            min="0"
            step="1"
            placeholder={t.invoiceAmountLabel}
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
            className="input-field"
          />
          <input
            type="date"
            value={form.due_date}
            onChange={(e) => setForm({ ...form, due_date: e.target.value })}
            className="input-field"
          />
          <button type="submit" disabled={busy} className="btn-primary sm:col-span-2">
            + {t.createInvoiceTitle}
          </button>
        </form>
      )}

      {invoices.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">{t.noInvoicesYet}</div>
      ) : (
        <div className="space-y-2.5">
          {invoices.map((inv) => {
            const badgeClass =
              inv.status === "paid"
                ? "bg-emerald-100 text-emerald-800"
                : inv.status === "overdue"
                ? "bg-red-100 text-red-800"
                : "bg-amber-100 text-amber-900";
            return (
              <article
                key={inv.id}
                className="card flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-slate-400">{inv.invoice_number}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>
                      {inv.status === "paid" ? t.paid : inv.status === "overdue" ? t.overdue : t.due}
                    </span>
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-slate-900">{inv.milestone}</h3>
                  {inv.due_date && (
                    <p className="text-xs text-slate-500">
                      {t.dueDateLabel}: {formatDate(inv.due_date, lang)}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900">{formatINR(inv.amount)}</span>
                  {isBuilder && inv.status !== "paid" && (
                    <button
                      type="button"
                      onClick={() => handleStatus(inv.id, "paid")}
                      className="btn-primary min-h-[34px] px-3 py-1 text-xs"
                    >
                      {t.markPaid}
                    </button>
                  )}
                  {isBuilder && inv.status === "due" && (
                    <button
                      type="button"
                      onClick={() => handleStatus(inv.id, "overdue")}
                      className="btn-secondary min-h-[34px] px-3 py-1 text-xs text-red-700"
                    >
                      {t.markOverdue}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
