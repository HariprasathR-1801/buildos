"use client";

import { formatDate, formatDateTime } from "@/lib/api";
import { getStatusLabel } from "@/lib/i18n";

export default function ClientDashboard({ projects, lang, t, onOpenProject }) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {t.clientTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t.clientSubtitle}</p>
        </div>
      </div>

      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-medium text-emerald-800">
        {t.clientPrivacyNote}
      </div>

      {projects.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-base font-semibold text-slate-800">{t.noProjectsTitle}</p>
          <p className="mt-1 text-sm text-slate-500">{t.noProjectsMember}</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {projects.map((p) => (
            <article key={p.id} className="card flex flex-col justify-between p-5 border-l-4 border-l-emerald-500">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{p.name}</h2>
                    {p.location && <p className="text-sm text-slate-500">{p.location}</p>}
                  </div>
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

                <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  <div>
                    <span className="block text-slate-400">{t.updates}</span>
                    <span className="text-base font-bold text-slate-900">{p.update_count ?? 0}</span>
                  </div>
                  <div>
                    <span className="block text-slate-400">{t.photos}</span>
                    <span className="text-base font-bold text-slate-900">{p.photo_count ?? 0}</span>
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
    </div>
  );
}
