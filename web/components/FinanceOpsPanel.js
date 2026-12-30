"use client";

import { useState } from "react";
import { API_URL, apiRequest, authHeaders, formatDate, formatDateTime, formatINR } from "@/lib/api";

export default function FinanceOpsPanel({
  projectId,
  budgetSummary,
  materials,
  supplierRates,
  labour,
  notificationsData,
  lang,
  t,
  onChanged,
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const [matForm, setMatForm] = useState({
    name: "",
    quantity: "",
    unit: "bags",
    rate: "",
    supplier: "",
    low_stock_threshold: "",
  });

  const [rateForm, setRateForm] = useState({
    material_name: "",
    supplier: "",
    unit: "bags",
    rate: "",
    contact_phone: "",
  });

  const [labForm, setLabForm] = useState({
    worker: "",
    role_trade: "",
    work_date: "",
    attendance: "present",
    daily_wage: "",
  });

  async function addMaterial(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/materials`, {
        method: "POST",
        body: {
          name: matForm.name.trim(),
          quantity: Number(matForm.quantity || 0),
          unit: matForm.unit.trim() || "units",
          rate: Number(matForm.rate || 0),
          supplier: matForm.supplier.trim(),
          low_stock_threshold: Number(matForm.low_stock_threshold || 0),
        },
      });
      setMatForm({ name: "", quantity: "", unit: "bags", rate: "", supplier: "", low_stock_threshold: "" });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function addSupplierRate(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/supplier-rates`, {
        method: "POST",
        body: {
          material_name: rateForm.material_name.trim(),
          supplier: rateForm.supplier.trim(),
          unit: rateForm.unit.trim() || "units",
          rate: Number(rateForm.rate || 0),
          contact_phone: rateForm.contact_phone.trim(),
        },
      });
      setRateForm({ material_name: "", supplier: "", unit: "bags", rate: "", contact_phone: "" });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function addLabour(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/labour`, {
        method: "POST",
        body: {
          worker: labForm.worker.trim(),
          role_trade: labForm.role_trade.trim(),
          work_date: labForm.work_date || null,
          attendance: labForm.attendance,
          daily_wage: Number(labForm.daily_wage || 0),
        },
      });
      setLabForm({ worker: "", role_trade: "", work_date: "", attendance: "present", daily_wage: "" });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(path) {
    setErr("");
    try {
      await apiRequest(path, { method: "DELETE" });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function downloadExport(kind, filename) {
    setErr("");
    try {
      const res = await fetch(`${API_URL}/projects/${projectId}/export/${kind}`, {
        headers: authHeaders(),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e2) {
      setErr(e2.message);
    }
  }

  // Group supplier rates by lowercase material name to highlight lowest rate
  const lowestByMaterial = {};
  for (const r of supplierRates) {
    const key = r.material_name.trim().toLowerCase();
    const val = Number(r.rate);
    if (lowestByMaterial[key] === undefined || val < lowestByMaterial[key]) {
      lowestByMaterial[key] = val;
    }
  }

  const exceeded = budgetSummary?.is_exceeded;
  const pct = Math.min(100, Number(budgetSummary?.percent_used || 0));
  const notifications = notificationsData?.notifications || [];

  return (
    <div className="space-y-6">
      {err && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {/* BUDGET EXCEEDED ALERT & SUMMARY */}
      {budgetSummary && (
        <section
          className={`card space-y-4 p-5 ${
            exceeded ? "border-red-300 bg-red-50/40" : "border-slate-200"
          }`}
        >
          {exceeded && (
            <div className="rounded-lg border border-red-300 bg-red-100 px-4 py-3 text-sm text-red-900">
              <p className="font-bold">{t.budgetExceededTitle}</p>
              <p className="mt-0.5 text-xs">
                {t.budgetExceededDesc} ({t.overBy}: <b>{formatINR(budgetSummary.over_by)}</b>)
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <span className="block text-[11px] text-slate-500">{t.budget}</span>
              <span className="text-base font-bold text-slate-900">{formatINR(budgetSummary.budget_cap)}</span>
            </div>
            <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <span className="block text-[11px] text-slate-500">{t.materialSpent}</span>
              <span className="text-base font-bold text-slate-900">{formatINR(budgetSummary.material_spent)}</span>
            </div>
            <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <span className="block text-[11px] text-slate-500">{t.labourSpent}</span>
              <span className="text-base font-bold text-slate-900">{formatINR(budgetSummary.labour_spent)}</span>
            </div>
            <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <span className="block text-[11px] text-slate-500">
                {exceeded ? t.overBy : t.remaining}
              </span>
              <span className={`text-base font-bold ${exceeded ? "text-red-700" : "text-emerald-700"}`}>
                {formatINR(exceeded ? budgetSummary.over_by : budgetSummary.remaining)}
              </span>
            </div>
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-medium text-slate-600">
                {t.spent}: {formatINR(budgetSummary.total_spent)} ({budgetSummary.percent_used}%)
              </span>
              <span className={`font-semibold ${exceeded ? "text-red-700" : "text-emerald-700"}`}>
                {exceeded ? t.budgetExceededTitle : t.budgetHealthy}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full rounded-full ${exceeded ? "bg-red-600" : "bg-amber-500"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </section>
      )}

      {/* MATERIAL STOCK */}
      <section className="card space-y-4 p-5">
        <h2 className="text-base font-bold text-slate-900">{t.materialsTitle}</h2>
        <form onSubmit={addMaterial} className="grid gap-2 sm:grid-cols-6">
          <input
            required
            placeholder={t.materialName}
            value={matForm.name}
            onChange={(e) => setMatForm({ ...matForm, name: e.target.value })}
            className="input-field sm:col-span-2"
          />
          <input
            required
            type="number"
            min="0"
            step="0.01"
            placeholder={t.quantity}
            value={matForm.quantity}
            onChange={(e) => setMatForm({ ...matForm, quantity: e.target.value })}
            className="input-field"
          />
          <input
            required
            placeholder={t.unit}
            value={matForm.unit}
            onChange={(e) => setMatForm({ ...matForm, unit: e.target.value })}
            className="input-field"
          />
          <input
            required
            type="number"
            min="0"
            step="0.01"
            placeholder={t.rate}
            value={matForm.rate}
            onChange={(e) => setMatForm({ ...matForm, rate: e.target.value })}
            className="input-field"
          />
          <input
            placeholder={t.supplier}
            value={matForm.supplier}
            onChange={(e) => setMatForm({ ...matForm, supplier: e.target.value })}
            className="input-field"
          />
          <input
            type="number"
            min="0"
            step="0.01"
            placeholder={t.lowStockThreshold}
            value={matForm.low_stock_threshold}
            onChange={(e) => setMatForm({ ...matForm, low_stock_threshold: e.target.value })}
            className="input-field sm:col-span-2"
          />
          <button type="submit" disabled={busy} className="btn-primary sm:col-span-2">
            + {t.addMaterial}
          </button>
        </form>

        {materials.length === 0 ? (
          <p className="text-sm text-slate-500">{t.noMaterialsYet}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-3">{t.materialName}</th>
                  <th className="py-2 pr-3">{t.quantity}</th>
                  <th className="py-2 pr-3">{t.rate}</th>
                  <th className="py-2 pr-3">{t.supplier}</th>
                  <th className="py-2 pr-3 text-right">{t.spent}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {materials.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {m.name}
                      {m.is_low_stock && (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          {t.lowStockBadge}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      {Number(m.quantity)} {m.unit}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">{formatINR(m.rate)}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{m.supplier || "—"}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">
                      {formatINR(m.total_cost)}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => removeItem(`/projects/${projectId}/materials/${m.id}`)}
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
        )}
      </section>

      {/* SUPPLIER RATE COMPARISON */}
      <section className="card space-y-4 p-5">
        <h2 className="text-base font-bold text-slate-900">{t.supplierRatesTitle}</h2>
        <form onSubmit={addSupplierRate} className="grid gap-2 sm:grid-cols-6">
          <input
            required
            placeholder={t.materialName}
            value={rateForm.material_name}
            onChange={(e) => setRateForm({ ...rateForm, material_name: e.target.value })}
            className="input-field sm:col-span-2"
          />
          <input
            required
            placeholder={t.supplier}
            value={rateForm.supplier}
            onChange={(e) => setRateForm({ ...rateForm, supplier: e.target.value })}
            className="input-field"
          />
          <input
            required
            type="number"
            min="0"
            step="0.01"
            placeholder={t.rate}
            value={rateForm.rate}
            onChange={(e) => setRateForm({ ...rateForm, rate: e.target.value })}
            className="input-field"
          />
          <input
            placeholder={t.unit}
            value={rateForm.unit}
            onChange={(e) => setRateForm({ ...rateForm, unit: e.target.value })}
            className="input-field"
          />
          <input
            placeholder={t.contactPhone}
            value={rateForm.contact_phone}
            onChange={(e) => setRateForm({ ...rateForm, contact_phone: e.target.value })}
            className="input-field"
          />
          <button type="submit" disabled={busy} className="btn-secondary sm:col-span-2">
            + {t.addRate}
          </button>
        </form>

        {supplierRates.length === 0 ? (
          <p className="text-sm text-slate-500">{t.noRatesYet}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-3">{t.materialName}</th>
                  <th className="py-2 pr-3">{t.supplier}</th>
                  <th className="py-2 pr-3">{t.rate}</th>
                  <th className="py-2 pr-3">{t.contactPhone}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {supplierRates.map((r) => {
                  const key = r.material_name.trim().toLowerCase();
                  const isLowest = Number(r.rate) === lowestByMaterial[key];
                  return (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900">{r.material_name}</td>
                      <td className="py-2.5 pr-3 text-slate-700">{r.supplier}</td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900">
                        {formatINR(r.rate)} / {r.unit}
                        {isLowest && (
                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                            {t.bestRate}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-500">{r.contact_phone || "—"}</td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => removeItem(`/projects/${projectId}/supplier-rates/${r.id}`)}
                          className="text-xs font-medium text-red-600 hover:underline"
                        >
                          {t.remove}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* LABOUR ATTENDANCE & WAGES */}
      <section className="card space-y-4 p-5">
        <h2 className="text-base font-bold text-slate-900">{t.labourTitle}</h2>
        <form onSubmit={addLabour} className="grid gap-2 sm:grid-cols-6">
          <input
            required
            placeholder={t.workerName}
            value={labForm.worker}
            onChange={(e) => setLabForm({ ...labForm, worker: e.target.value })}
            className="input-field sm:col-span-2"
          />
          <input
            placeholder={t.trade}
            value={labForm.role_trade}
            onChange={(e) => setLabForm({ ...labForm, role_trade: e.target.value })}
            className="input-field"
          />
          <input
            type="date"
            value={labForm.work_date}
            onChange={(e) => setLabForm({ ...labForm, work_date: e.target.value })}
            className="input-field"
          />
          <select
            value={labForm.attendance}
            onChange={(e) => setLabForm({ ...labForm, attendance: e.target.value })}
            className="input-field"
          >
            <option value="present">{t.present}</option>
            <option value="half_day">{t.halfDay}</option>
            <option value="absent">{t.absent}</option>
          </select>
          <input
            required
            type="number"
            min="0"
            step="1"
            placeholder={t.dailyWage}
            value={labForm.daily_wage}
            onChange={(e) => setLabForm({ ...labForm, daily_wage: e.target.value })}
            className="input-field"
          />
          <button type="submit" disabled={busy} className="btn-primary sm:col-span-2">
            + {t.addLabour}
          </button>
        </form>

        {labour.length === 0 ? (
          <p className="text-sm text-slate-500">{t.noLabourYet}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-2 pr-3">{t.workerName}</th>
                  <th className="py-2 pr-3">{t.trade}</th>
                  <th className="py-2 pr-3">{t.workDate}</th>
                  <th className="py-2 pr-3">{t.attendance}</th>
                  <th className="py-2 pr-3 text-right">{t.earned}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {labour.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{l.worker}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{l.role_trade || "—"}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{formatDate(l.work_date, lang)}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          l.attendance === "present"
                            ? "bg-emerald-100 text-emerald-800"
                            : l.attendance === "half_day"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-red-100 text-red-800"
                        }`}
                      >
                        {l.attendance === "present"
                          ? t.present
                          : l.attendance === "half_day"
                          ? t.halfDay
                          : t.absent}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">
                      {formatINR(l.earned_wage)}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => removeItem(`/projects/${projectId}/labour/${l.id}`)}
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
        )}
      </section>

      {/* WHATSAPP ALERTS LOG (OFF by default) */}
      <section className="card space-y-3 p-5">
        <h2 className="text-base font-bold text-slate-900">{t.exportTitle}</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadExport("excel", `buildos-project-${projectId}.xlsx`)}
            className="btn-primary min-h-[40px] text-xs sm:text-sm"
          >
            {t.exportExcel}
          </button>
          <button
            type="button"
            onClick={() => downloadExport("tally", `buildos-tally-project-${projectId}.xml`)}
            className="btn-dark min-h-[40px] text-xs sm:text-sm"
          >
            {t.exportTally}
          </button>
        </div>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="text-base font-bold text-slate-900">{t.whatsappAlertsTitle}</h2>
        <div
          className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
            notificationsData?.whatsapp_enabled
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          {notificationsData?.whatsapp_enabled ? t.whatsappOnBanner : t.whatsappOffBanner}
        </div>
        {notifications.length === 0 ? (
          <p className="text-sm text-slate-500">{t.noNotificationsYet}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {notifications.map((n) => (
              <li key={n.id} className="py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{n.event_type}</span>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                      {n.status === "skipped_disabled" ? t.skippedDisabled : n.status}
                    </span>
                    <time className="text-slate-400">{formatDateTime(n.created_at, lang)}</time>
                  </div>
                </div>
                <p className="mt-1 text-slate-600">{n.message_body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
