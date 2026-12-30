"use client";

import { useState } from "react";
import { apiRequest, formatDate } from "@/lib/api";

function getReasonLabel(reason, t) {
  if (reason === "rain") return t.reasonRain;
  if (reason === "material") return t.reasonMaterial;
  if (reason === "labour") return t.reasonLabour;
  if (reason === "other") return t.reasonOther;
  return reason || "";
}

function getPhaseStatusLabel(status, t) {
  if (status === "completed") return t.phaseCompleted;
  if (status === "delayed") return t.phaseDelayed;
  if (status === "in_progress") return t.phaseInProgress;
  return t.phasePending;
}

export default function PhasesPanel({
  projectId,
  phases,
  role,
  lang,
  t,
  onChanged,
}) {
  const isBuilder = role === "builder";
  const canUpdate = role === "builder" || role === "engineer";

  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const [createForm, setCreateForm] = useState({
    name: "",
    planned_start: "",
    planned_end: "",
    progress_pct: 0,
    status: "pending",
    delay_reason: "",
    delay_note: "",
  });

  const [editForm, setEditForm] = useState({
    progress_pct: 0,
    status: "in_progress",
    delay_reason: "",
    delay_note: "",
  });

  function startEdit(phase) {
    setMsg(null);
    setEditingId(phase.id);
    setEditForm({
      progress_pct: phase.progress_pct ?? 0,
      status: phase.status || "pending",
      delay_reason: phase.delay_reason || "",
      delay_note: phase.delay_note || "",
    });
  }

  async function handleCreate(e) {
    e.preventDefault();
    setMsg(null);
    if (createForm.status === "delayed" && !createForm.delay_reason) {
      setMsg({ type: "err", text: t.delayReasonRequired });
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/phases`, {
        method: "POST",
        body: {
          name: createForm.name.trim(),
          planned_start: createForm.planned_start || null,
          planned_end: createForm.planned_end || null,
          progress_pct: Number(createForm.progress_pct || 0),
          status: createForm.status,
          delay_reason: createForm.delay_reason || null,
          delay_note: createForm.delay_note.trim(),
        },
      });
      setCreateForm({
        name: "",
        planned_start: "",
        planned_end: "",
        progress_pct: 0,
        status: "pending",
        delay_reason: "",
        delay_note: "",
      });
      setShowAdd(false);
      await onChanged();
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(e, phase) {
    e.preventDefault();
    setMsg(null);
    if (editForm.status === "delayed" && !editForm.delay_reason) {
      setMsg({ type: "err", text: t.delayReasonRequired });
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/phases/${phase.id}`, {
        method: "PATCH",
        body: {
          progress_pct: Number(editForm.progress_pct || 0),
          status: editForm.status,
          delay_reason: editForm.delay_reason || null,
          delay_note: editForm.delay_note.trim(),
        },
      });
      setEditingId(null);
      await onChanged();
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(phaseId) {
    setMsg(null);
    try {
      await apiRequest(`/projects/${projectId}/phases/${phaseId}`, { method: "DELETE" });
      await onChanged();
    } catch (err) {
      setMsg({ type: "err", text: err.message });
    }
  }

  const delayedCount = phases.filter((p) => p.schedule_status === "delayed").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              delayedCount > 0
                ? "bg-red-100 text-red-800"
                : "bg-emerald-100 text-emerald-800"
            }`}
          >
            {delayedCount > 0
              ? `${delayedCount} ${t.delayedPhasesCount}`
              : t.onTrack}
          </span>
        </div>
        {isBuilder && (
          <button
            type="button"
            onClick={() => {
              setMsg(null);
              setShowAdd(!showAdd);
            }}
            className="btn-primary min-h-[40px] text-xs sm:text-sm"
          >
            + {t.addPhase}
          </button>
        )}
      </div>

      {msg && (
        <div
          role={msg.type === "err" ? "alert" : "status"}
          className={`rounded-lg border px-4 py-2.5 text-sm ${
            msg.type === "err"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {msg.text}
        </div>
      )}

      {isBuilder && showAdd && (
        <form onSubmit={handleCreate} className="card space-y-3 border-amber-200 p-5">
          <h3 className="text-base font-bold text-slate-900">{t.addPhase}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">{t.phaseName}</label>
              <input
                required
                value={createForm.name}
                onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                placeholder={t.phaseNamePlaceholder}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t.plannedStart}</label>
              <input
                type="date"
                value={createForm.planned_start}
                onChange={(e) => setCreateForm({ ...createForm, planned_start: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t.plannedEnd}</label>
              <input
                type="date"
                value={createForm.planned_end}
                onChange={(e) => setCreateForm({ ...createForm, planned_end: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t.scheduleLabel}</label>
              <select
                value={createForm.status}
                onChange={(e) => setCreateForm({ ...createForm, status: e.target.value })}
                className="input-field"
              >
                <option value="pending">{t.phasePending}</option>
                <option value="in_progress">{t.phaseInProgress}</option>
                <option value="delayed">{t.phaseDelayed}</option>
                <option value="completed">{t.phaseCompleted}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                {t.progress} ({createForm.progress_pct}%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={createForm.progress_pct}
                onChange={(e) => setCreateForm({ ...createForm, progress_pct: e.target.value })}
                className="input-field"
              />
            </div>
            {createForm.status === "delayed" && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-red-700">
                    {t.delayReason} *
                  </label>
                  <select
                    required
                    value={createForm.delay_reason}
                    onChange={(e) => setCreateForm({ ...createForm, delay_reason: e.target.value })}
                    className="input-field border-red-300"
                  >
                    <option value="">{t.chooseReason}</option>
                    <option value="rain">{t.reasonRain}</option>
                    <option value="material">{t.reasonMaterial}</option>
                    <option value="labour">{t.reasonLabour}</option>
                    <option value="other">{t.reasonOther}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">{t.delayNote}</label>
                  <input
                    value={createForm.delay_note}
                    onChange={(e) => setCreateForm({ ...createForm, delay_note: e.target.value })}
                    placeholder={t.delayNotePlaceholder}
                    className="input-field"
                  />
                </div>
              </>
            )}
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="btn-primary">
              {t.savePhase}
            </button>
            <button type="button" onClick={() => setShowAdd(false)} className="btn-secondary">
              {t.cancel}
            </button>
          </div>
        </form>
      )}

      {phases.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">{t.noPhasesYet}</div>
      ) : (
        <div className="space-y-3">
          {phases.map((p) => {
            const isDelayed = p.schedule_status === "delayed";
            const isDone = p.schedule_status === "completed";
            const badgeClass = isDelayed
              ? "bg-red-100 text-red-800"
              : isDone
              ? "bg-emerald-100 text-emerald-800"
              : "bg-sky-100 text-sky-800";
            const scheduleText = isDelayed
              ? `${p.delay_days} ${p.delay_days === 1 ? t.dayDelayed : t.daysDelayed}`
              : isDone
              ? t.phaseCompleted
              : t.onTrack;

            return (
              <article
                key={p.id}
                className={`card space-y-3 border-l-4 p-4 ${
                  isDelayed
                    ? "border-l-red-500"
                    : isDone
                    ? "border-l-emerald-500"
                    : "border-l-sky-500"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{p.name}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatDate(p.planned_start, lang)} — {formatDate(p.planned_end, lang)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>
                      {scheduleText}
                    </span>
                    {p.delay_reason && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                        {getReasonLabel(p.delay_reason, t)}
                      </span>
                    )}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {getPhaseStatusLabel(p.status, t)}
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-500">
                    <span>{t.progress}</span>
                    <span className="font-semibold text-slate-800">{p.progress_pct}%</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isDelayed ? "bg-red-500" : isDone ? "bg-emerald-500" : "bg-sky-500"
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, p.progress_pct || 0))}%` }}
                    />
                  </div>
                </div>

                {p.delay_note && (
                  <p className="rounded-lg bg-red-50/70 px-3 py-2 text-xs text-red-800">
                    {p.delay_note}
                  </p>
                )}

                {canUpdate && editingId !== p.id && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className="btn-secondary min-h-[36px] px-3 py-1 text-xs"
                    >
                      {t.updateProgress}
                    </button>
                    {isBuilder && (
                      <button
                        type="button"
                        onClick={() => handleDelete(p.id)}
                        className="rounded-lg border border-red-200 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        {t.deleteConfirm}
                      </button>
                    )}
                  </div>
                )}

                {canUpdate && editingId === p.id && (
                  <form
                    onSubmit={(e) => handleSaveEdit(e, p)}
                    className="mt-2 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2"
                  >
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">{t.scheduleLabel}</label>
                      <select
                        value={editForm.status}
                        onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                        className="input-field"
                      >
                        <option value="pending">{t.phasePending}</option>
                        <option value="in_progress">{t.phaseInProgress}</option>
                        <option value="delayed">{t.phaseDelayed}</option>
                        <option value="completed">{t.phaseCompleted}</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        {t.progress} (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={editForm.progress_pct}
                        onChange={(e) => setEditForm({ ...editForm, progress_pct: e.target.value })}
                        className="input-field"
                      />
                    </div>
                    {(editForm.status === "delayed" || p.is_overdue) && (
                      <>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-red-700">
                            {t.delayReason} *
                          </label>
                          <select
                            required={editForm.status === "delayed"}
                            value={editForm.delay_reason}
                            onChange={(e) => setEditForm({ ...editForm, delay_reason: e.target.value })}
                            className="input-field border-red-300"
                          >
                            <option value="">{t.chooseReason}</option>
                            <option value="rain">{t.reasonRain}</option>
                            <option value="material">{t.reasonMaterial}</option>
                            <option value="labour">{t.reasonLabour}</option>
                            <option value="other">{t.reasonOther}</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-slate-600">{t.delayNote}</label>
                          <input
                            value={editForm.delay_note}
                            onChange={(e) => setEditForm({ ...editForm, delay_note: e.target.value })}
                            placeholder={t.delayNotePlaceholder}
                            className="input-field"
                          />
                        </div>
                      </>
                    )}
                    <div className="flex gap-2 sm:col-span-2">
                      <button type="submit" disabled={busy} className="btn-primary min-h-[38px] text-xs">
                        {t.savePhase}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="btn-secondary min-h-[38px] text-xs"
                      >
                        {t.cancel}
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
