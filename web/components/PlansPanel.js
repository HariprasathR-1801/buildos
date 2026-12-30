"use client";

import { useState } from "react";
import { API_URL, apiRequest, authHeaders, formatDateTime, formatINR } from "@/lib/api";
import CadPreview from "./CadPreview";

export default function PlansPanel({
  projectId,
  plans,
  rates,
  role,
  lang,
  t,
  onChanged,
}) {
  const isBuilder = role === "builder";
  const isEngineer = role === "engineer";
  const isClient = role === "client";

  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [reviewNotes, setReviewNotes] = useState({});
  const [cadPreviews, setCadPreviews] = useState({});
  const [cadNotices, setCadNotices] = useState({});
  const [editingRates, setEditingRates] = useState({});

  // Interactive BOQ editor state (Builder only)
  const [editingPlanId, setEditingPlanId] = useState(null);
  const [boqDraft, setBoqDraft] = useState([]);

  async function handleGenerate(e) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setMsg(null);
    setBusy(true);
    try {
      const created = await apiRequest(`/projects/${projectId}/plans/generate`, {
        method: "POST",
        body: { prompt: prompt.trim() },
      });
      setPrompt("");
      setMsg({
        type: "ok",
        text: `${t.draftBadge}: ${formatINR(created.estimated_total)} — ${t.pendingEngApproval}`,
      });
      await onChanged();
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  function startEditBoq(plan) {
    setMsg(null);
    setEditingPlanId(plan.id);
    setBoqDraft(
      (plan.boq_items || []).map((b) => ({
        item_key: b.item_key || "",
        name: b.name || "",
        category: b.category || "material",
        quantity: Number(b.quantity || 0),
        unit: b.unit || "units",
        rate: Number(b.rate || 0),
      }))
    );
  }

  function updateBoqRow(idx, field, val) {
    setBoqDraft((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row))
    );
  }

  function addBoqRow() {
    setBoqDraft((prev) => [
      ...prev,
      { item_key: `custom_${Date.now()}`, name: "", category: "other", quantity: 1, unit: "lot", rate: 0 },
    ]);
  }

  function removeBoqRow(idx) {
    setBoqDraft((prev) => prev.filter((_, i) => i !== idx));
  }

  async function saveBoqEdit(planId) {
    setMsg(null);
    setBusy(true);
    try {
      const cleaned = boqDraft.filter((r) => r.name.trim());
      await apiRequest(`/projects/${projectId}/plans/${planId}`, {
        method: "PATCH",
        body: { boq_items: cleaned },
      });
      setEditingPlanId(null);
      setBoqDraft([]);
      setMsg({ type: "ok", text: `BOQ saved! ${t.pendingEngApproval}` });
      await onChanged();
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePlan(planId) {
    setMsg(null);
    try {
      await apiRequest(`/projects/${projectId}/plans/${planId}`, { method: "DELETE" });
      await onChanged();
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    }
  }

  async function handleReview(planId, decision) {
    setMsg(null);
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/plans/${planId}/review`, {
        method: "POST",
        body: { decision, review_note: reviewNotes[planId] || "" },
      });
      await onChanged();
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleCad(planId, mode) {
    setMsg(null);
    try {
      const res = await apiRequest(`/projects/${projectId}/plans/${planId}/render-${mode}`, {
        method: "POST",
      });
      if (res.layout) {
        setCadPreviews((prev) => ({
          ...prev,
          [planId]: { layout: res.layout, mode },
        }));
      }
      setCadNotices((prev) => ({
        ...prev,
        [`${planId}-${mode}`]: res.message || t.cadNotConnected,
      }));
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    }
  }

  async function handleDownloadPdf(planId) {
    setMsg(null);
    try {
      const res = await fetch(`${API_URL}/projects/${projectId}/plans/${planId}/quotation.pdf`, {
        headers: authHeaders(),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Could not download PDF");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `buildos-quotation-plan-${planId}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    }
  }

  async function handleSaveRate(rateItem) {
    const raw = editingRates[rateItem.id] !== undefined ? editingRates[rateItem.id] : rateItem.rate;
    const newRate = Number(raw);
    if (Number.isNaN(newRate) || newRate < 0) return;
    setMsg(null);
    try {
      await apiRequest(`/rates/${rateItem.id}`, {
        method: "PATCH",
        body: { rate: newRate },
      });
      setMsg({ type: "ok", text: `${rateItem.name}: ${formatINR(newRate)} saved!` });
      await onChanged();
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    }
  }

  const draftLiveTotal = boqDraft.reduce(
    (s, r) => s + Number(r.quantity || 0) * Number(r.rate || 0),
    0
  );

  return (
    <div className="space-y-6">
      {msg && (
        <div
          role={msg.type === "err" ? "alert" : "status"}
          className={`rounded-lg border px-4 py-3 text-sm ${
            msg.type === "err"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Builder Prompt Box */}
      {isBuilder && (
        <form onSubmit={handleGenerate} className="card space-y-3 border-amber-200 p-5">
          <h2 className="text-base font-bold text-slate-900">{t.aiPromptTitle}</h2>
          <p className="text-xs text-slate-500">{t.pendingEngApproval}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              required
              minLength={5}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t.aiPromptPlaceholder}
              className="input-field"
            />
            <button type="submit" disabled={busy} className="btn-primary shrink-0">
              {busy ? t.generating : t.generateDraft}
            </button>
          </div>
        </form>
      )}

      {/* Plans List */}
      {plans.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">{t.noPlansYet}</div>
      ) : (
        <div className="space-y-4">
          {plans.map((pl) => {
            const req = pl.requirements || {};
            const isApproved = pl.review_status === "approved";
            const isEditing = editingPlanId === pl.id;
            const badgeClass = isApproved
              ? "bg-emerald-100 text-emerald-800"
              : pl.review_status === "changes_requested"
              ? "bg-red-100 text-red-800"
              : "bg-amber-100 text-amber-900";
            const badgeText = isApproved
              ? t.approvedBadge
              : pl.review_status === "changes_requested"
              ? t.changesRequestedBadge
              : t.draftBadge;

            return (
              <article key={pl.id} className="card space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-3 py-0.5 text-xs font-bold ${badgeClass}`}>
                        {badgeText}
                      </span>
                      <span className="text-xs text-slate-400">
                        {formatDateTime(pl.created_at, lang)}
                      </span>
                    </div>
                    <p className="mt-2 text-base font-bold text-slate-900">"{pl.prompt}"</p>
                  </div>
                  <div className="text-right">
                    <span className="block text-[11px] uppercase tracking-wide text-slate-500">
                      {t.estimatedTotal}
                    </span>
                    <span className="text-xl font-bold text-slate-900">
                      {formatINR(isEditing ? draftLiveTotal : pl.estimated_total)}
                    </span>
                  </div>
                </div>

                {/* Structured Requirements */}
                <div className="rounded-lg bg-slate-50 p-3 text-xs">
                  <p className="mb-1.5 font-semibold text-slate-600">{t.requirementsLabel}</p>
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded bg-white px-2.5 py-1 ring-1 ring-slate-200">
                      <b>{req.area_sqft}</b> sq ft
                    </span>
                    <span className="rounded bg-white px-2.5 py-1 ring-1 ring-slate-200">
                      <b>{req.bedrooms}</b> BHK
                    </span>
                    <span className="rounded bg-white px-2.5 py-1 ring-1 ring-slate-200">
                      <b>{req.bathrooms}</b> Bath
                    </span>
                    <span className="rounded bg-white px-2.5 py-1 ring-1 ring-slate-200">
                      <b>{req.floors}</b> Floor(s)
                    </span>
                    <span className="rounded bg-white px-2.5 py-1 capitalize ring-1 ring-slate-200">
                      {req.facing} facing
                    </span>
                    <span className="rounded bg-white px-2.5 py-1 capitalize ring-1 ring-slate-200">
                      {req.finish_tier}
                    </span>
                  </div>
                </div>

                {/* BOQ Table / Interactive Editor */}
                {!isClient ? (
                  isEditing ? (
                    <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/40 p-3">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[540px] text-left text-xs">
                          <thead className="border-b border-amber-200 text-slate-600">
                            <tr>
                              <th className="py-1.5 pr-2">{t.colItem}</th>
                              <th className="py-1.5 pr-2">{t.quantity}</th>
                              <th className="py-1.5 pr-2">{t.unit}</th>
                              <th className="py-1.5 pr-2">{t.rate}</th>
                              <th className="py-1.5 pr-2 text-right">{t.colAmount}</th>
                              <th className="py-1.5" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-amber-100">
                            {boqDraft.map((row, idx) => (
                              <tr key={idx}>
                                <td className="py-1.5 pr-2">
                                  <input
                                    value={row.name}
                                    onChange={(e) => updateBoqRow(idx, "name", e.target.value)}
                                    className="input-field min-h-[36px] py-1 text-xs"
                                  />
                                </td>
                                <td className="py-1.5 pr-2">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.1"
                                    value={row.quantity}
                                    onChange={(e) => updateBoqRow(idx, "quantity", e.target.value)}
                                    className="input-field min-h-[36px] w-20 py-1 text-xs"
                                  />
                                </td>
                                <td className="py-1.5 pr-2">
                                  <input
                                    value={row.unit}
                                    onChange={(e) => updateBoqRow(idx, "unit", e.target.value)}
                                    className="input-field min-h-[36px] w-20 py-1 text-xs"
                                  />
                                </td>
                                <td className="py-1.5 pr-2">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={row.rate}
                                    onChange={(e) => updateBoqRow(idx, "rate", e.target.value)}
                                    className="input-field min-h-[36px] w-24 py-1 text-xs"
                                  />
                                </td>
                                <td className="py-1.5 pr-2 text-right font-semibold text-slate-900">
                                  {formatINR(Number(row.quantity || 0) * Number(row.rate || 0))}
                                </td>
                                <td className="py-1.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => removeBoqRow(idx)}
                                    className="text-xs font-medium text-red-600 hover:underline"
                                  >
                                    {t.remove}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={addBoqRow}
                          className="btn-secondary min-h-[36px] px-3 py-1 text-xs"
                        >
                          + Add row
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => saveBoqEdit(pl.id)}
                          className="btn-primary min-h-[36px] px-3 py-1 text-xs"
                        >
                          {t.saveBoq}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlanId(null);
                            setBoqDraft([]);
                          }}
                          className="btn-secondary min-h-[36px] px-3 py-1 text-xs"
                        >
                          {t.cancel}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[520px] text-left text-xs sm:text-sm">
                        <thead className="border-b border-slate-200 text-xs text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">{t.colItem}</th>
                            <th className="py-2 pr-3 text-right">{t.quantity}</th>
                            <th className="py-2 pr-3 text-right">{t.rate}</th>
                            <th className="py-2 text-right">{t.colAmount}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(pl.boq_items || []).map((b, i) => (
                            <tr key={`${b.item_key}-${i}`}>
                              <td className="py-2 pr-3 font-medium text-slate-900">{b.name}</td>
                              <td className="py-2 pr-3 text-right text-slate-600">
                                {Number(b.quantity).toLocaleString("en-IN")} {b.unit}
                              </td>
                              <td className="py-2 pr-3 text-right text-slate-600">
                                {formatINR(b.rate)}
                              </td>
                              <td className="py-2 text-right font-semibold text-slate-900">
                                {formatINR(b.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {(pl.boq_items || []).map((b, i) => (
                      <span
                        key={i}
                        className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700"
                      >
                        {b.name}
                      </span>
                    ))}
                  </div>
                )}

                {pl.review_note && (
                  <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
                    <b>{pl.approved_by_name || "Engineer"}:</b> {pl.review_note}
                  </p>
                )}

                {/* Actions: Edit BOQ + CAD Stubs + PDF + Delete */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(!isClient || isApproved) && (
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(pl.id)}
                      className="btn-dark min-h-[38px] text-xs"
                    >
                      {t.downloadQuotationPdf}
                    </button>
                  )}
                  {isBuilder && !isEditing && (
                    <button
                      type="button"
                      onClick={() => startEditBoq(pl)}
                      className="btn-primary min-h-[38px] text-xs"
                    >
                      {t.editBoq}
                    </button>
                  )}
                  {!isClient && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleCad(pl.id, "2d")}
                        className="btn-secondary min-h-[38px] text-xs"
                      >
                        {t.render2d}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCad(pl.id, "3d")}
                        className="btn-secondary min-h-[38px] text-xs"
                      >
                        {t.render3d}
                      </button>
                    </>
                  )}
                  {isBuilder && (
                    <button
                      type="button"
                      onClick={() => handleDeletePlan(pl.id)}
                      className="rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      {t.deleteConfirm}
                    </button>
                  )}
                </div>

                {(cadNotices[`${pl.id}-2d`] || cadNotices[`${pl.id}-3d`]) && (
                  <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                    {cadNotices[`${pl.id}-2d`] || cadNotices[`${pl.id}-3d`]}
                  </p>
                )}

                {cadPreviews[pl.id] && (
                  <CadPreview
                    key={`${pl.id}-${cadPreviews[pl.id].mode}`}
                    layout={cadPreviews[pl.id].layout}
                    initialMode={cadPreviews[pl.id].mode}
                    onClose={() =>
                      setCadPreviews((prev) => {
                        const copy = { ...prev };
                        delete copy[pl.id];
                        return copy;
                      })
                    }
                  />
                )}

                {/* Engineer Review Controls */}
                {isEngineer && (
                  <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/50 p-3">
                    <input
                      value={reviewNotes[pl.id] || ""}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [pl.id]: e.target.value }))
                      }
                      placeholder={t.reviewNotePlaceholder}
                      className="input-field"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReview(pl.id, "approved")}
                        className="btn-primary min-h-[38px] text-xs"
                      >
                        {t.approvePlan}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReview(pl.id, "changes_requested")}
                        className="btn-secondary min-h-[38px] text-xs text-red-700"
                      >
                        {t.requestChanges}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Editable Local Material Rates (Builder only) */}
      {isBuilder && (
        <section className="card space-y-3 p-5">
          <h2 className="text-base font-bold text-slate-900">{t.localRatesTitle}</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-3">{t.colItem}</th>
                  <th className="py-2 pr-3">{t.unit}</th>
                  <th className="py-2 pr-3">{t.rate}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(rates || []).map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 font-medium text-slate-900">{r.name}</td>
                    <td className="py-2 pr-3 text-slate-500">{r.unit}</td>
                    <td className="py-2 pr-3">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={editingRates[r.id] !== undefined ? editingRates[r.id] : Number(r.rate)}
                        onChange={(e) =>
                          setEditingRates((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        className="input-field min-h-[36px] w-28 py-1"
                      />
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleSaveRate(r)}
                        className="btn-secondary min-h-[34px] px-3 py-1 text-xs"
                      >
                        {t.saveRate}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
