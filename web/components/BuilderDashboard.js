"use client";

import { useState } from "react";
import { apiRequest, formatDate, formatDateTime, formatINR } from "@/lib/api";
import { getRoleLabel, getStatusLabel } from "@/lib/i18n";

export default function BuilderDashboard({
  projects,
  summary,
  team,
  lang,
  t,
  onOpenProject,
  onRefresh,
}) {
  const [activePanel, setActivePanel] = useState(null); // "project" | "person" | null
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: "ok" | "err", text: string }

  const [projForm, setProjForm] = useState({
    name: "",
    location: "",
    budget: "",
    start_date: "",
    end_date: "",
  });

  const [personForm, setPersonForm] = useState({
    name: "",
    phone: "",
    password: "",
    role: "engineer",
    language: "en",
  });

  async function handleCreateProject(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest("/projects", {
        method: "POST",
        body: {
          name: projForm.name.trim(),
          location: projForm.location.trim(),
          budget: Number(projForm.budget || 0),
          start_date: projForm.start_date || null,
          end_date: projForm.end_date || null,
        },
      });
      setProjForm({ name: "", location: "", budget: "", start_date: "", end_date: "" });
      setActivePanel(null);
      setFeedback({ type: "ok", text: t.projectCreated });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePerson(e) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest("/users", {
        method: "POST",
        body: {
          name: personForm.name.trim(),
          phone: personForm.phone.trim(),
          password: personForm.password,
          role: personForm.role,
          language: personForm.language,
        },
      });
      setPersonForm({ name: "", phone: "", password: "", role: "engineer", language: "en" });
      setActivePanel(null);
      setFeedback({ type: "ok", text: t.personCreated });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {t.builderTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t.builderSubtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setActivePanel(activePanel === "person" ? null : "person");
            }}
            className="btn-secondary"
          >
            + {t.addPerson}
          </button>
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setActivePanel(activePanel === "project" ? null : "project");
            }}
            className="btn-primary"
          >
            + {t.createProject}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t.kpiProjects}
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {summary?.project_count ?? projects.length}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t.kpiBudgetCap}
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {formatINR(summary?.total_budget ?? 0)}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t.spent}
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {formatINR(summary?.total_spent ?? 0)}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t.delayedPhasesCount}
          </p>
          <p className={`mt-1 text-2xl font-bold ${(summary?.delayed_phase_count ?? 0) > 0 ? "text-red-600" : "text-emerald-600"}`}>
            {summary?.delayed_phase_count ?? 0}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === "err" ? "alert" : "status"}
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === "err"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Expandable Create Project Form */}
      {activePanel === "project" && (
        <form onSubmit={handleCreateProject} className="card space-y-4 border-amber-300 p-5">
          <h2 className="text-lg font-bold text-slate-900">{t.createProjectTitle}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {t.projectName}
              </label>
              <input
                required
                value={projForm.name}
                onChange={(e) => setProjForm({ ...projForm, name: e.target.value })}
                placeholder={t.projectNamePlaceholder}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {t.location}
              </label>
              <input
                value={projForm.location}
                onChange={(e) => setProjForm({ ...projForm, location: e.target.value })}
                placeholder={t.locationPlaceholder}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {t.budget} (₹)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={projForm.budget}
                onChange={(e) => setProjForm({ ...projForm, budget: e.target.value })}
                placeholder={t.budgetPlaceholder}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {t.startDate}
              </label>
              <input
                type="date"
                value={projForm.start_date}
                onChange={(e) => setProjForm({ ...projForm, start_date: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {t.endDate}
              </label>
              <input
                type="date"
                value={projForm.end_date}
                onChange={(e) => setProjForm({ ...projForm, end_date: e.target.value })}
                className="input-field"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? t.creating : t.createProject}
            </button>
            <button type="button" onClick={() => setActivePanel(null)} className="btn-secondary">
              {t.cancel}
            </button>
          </div>
        </form>
      )}

      {/* Expandable Add Engineer / Client Form */}
      {activePanel === "person" && (
        <form onSubmit={handleCreatePerson} className="card space-y-4 border-sky-300 p-5">
          <h2 className="text-lg font-bold text-slate-900">{t.addPersonTitle}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {t.fullName}
              </label>
              <input
                required
                value={personForm.name}
                onChange={(e) => setPersonForm({ ...personForm, name: e.target.value })}
                placeholder={t.fullNamePlaceholder}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {t.phone}
              </label>
              <input
                required
                type="tel"
                value={personForm.phone}
                onChange={(e) => setPersonForm({ ...personForm, phone: e.target.value })}
                placeholder="9876543210"
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                {t.passwordMin}
              </label>
              <input
                required
                type="password"
                minLength={8}
                value={personForm.password}
                onChange={(e) => setPersonForm({ ...personForm, password: e.target.value })}
                placeholder="••••••••"
                className="input-field"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  {t.role}
                </label>
                <select
                  value={personForm.role}
                  onChange={(e) => setPersonForm({ ...personForm, role: e.target.value })}
                  className="input-field"
                >
                  <option value="engineer">{t.roleEngineer}</option>
                  <option value="client">{t.roleClient}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  {t.language}
                </label>
                <select
                  value={personForm.language}
                  onChange={(e) => setPersonForm({ ...personForm, language: e.target.value })}
                  className="input-field"
                >
                  <option value="en">English</option>
                  <option value="ta">தமிழ்</option>
                </select>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? t.saving : t.savePerson}
            </button>
            <button type="button" onClick={() => setActivePanel(null)} className="btn-secondary">
              {t.cancel}
            </button>
          </div>
        </form>
      )}

      {/* Projects Grid */}
      {projects.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="text-base font-semibold text-slate-800">{t.noProjectsTitle}</p>
          <p className="mt-1 text-sm text-slate-500">{t.noProjectsBuilder}</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((p) => (
            <article key={p.id} className="card flex flex-col justify-between border-l-4 border-l-amber-400 p-5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{p.name}</h2>
                    {p.location && <p className="text-sm text-slate-500">{p.location}</p>}
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {p.is_budget_exceeded && (
                      <span className="shrink-0 rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-800">
                        {t.budgetExceededTitle}
                      </span>
                    )}
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                        p.delayed_phase_count > 0
                          ? "bg-red-50 text-red-700"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {p.delayed_phase_count > 0
                        ? `${p.delayed_phase_count} ${t.delayedPhasesCount}`
                        : t.onTrack}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                  <div>
                    <span className="block text-slate-400">{t.budget}</span>
                    <span className="font-bold text-slate-900">{formatINR(p.budget)}</span>
                  </div>
                  <div>
                    <span className="block text-slate-400">{t.members}</span>
                    <span className="font-bold text-slate-900">{p.member_count ?? 0}</span>
                  </div>
                  <div>
                    <span className="block text-slate-400">{t.photos}</span>
                    <span className="font-bold text-slate-900">{p.photo_count ?? 0}</span>
                  </div>
                </div>

                <div className="space-y-1 text-xs text-slate-500">
                  {(p.start_date || p.end_date) && (
                    <p>
                      {formatDate(p.start_date, lang)} — {formatDate(p.end_date, lang)}
                    </p>
                  )}
                  <p>
                    {t.lastUpdate}:{" "}
                    <span className="font-medium text-slate-700">
                      {p.last_update_at ? formatDateTime(p.last_update_at, lang) : t.noUpdatesYet}
                    </span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenProject(p.id)}
                className="btn-dark mt-5 w-full"
              >
                {t.openProject}
              </button>
            </article>
          ))}
        </div>
      )}

      {/* Team Directory */}
      <section className="card p-5">
        <h2 className="text-base font-bold text-slate-900">{t.teamDirectory}</h2>
        {team.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">{t.noTeamYet}</p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {team.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{m.name}</p>
                  <p className="text-xs text-slate-500">{m.phone}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    m.role === "engineer"
                      ? "bg-sky-100 text-sky-800"
                      : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  {getRoleLabel(m.role, t)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
