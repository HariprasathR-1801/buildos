"use client";

import { useState } from "react";
import { apiRequest, formatDate, formatDateTime } from "@/lib/api";

export default function WeeklySummaryPanel({ projectId, summaries, role, lang, t, onChanged }) {
  const isBuilder = role === "builder";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function generate(language) {
    setErr("");
    setBusy(true);
    try {
      await apiRequest(`/projects/${projectId}/weekly-summaries/generate`, {
        method: "POST",
        body: { language },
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
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-medium text-emerald-800">
        {t.weeklySummaryPrivacyNote}
      </div>

      {err && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {err}
        </div>
      )}

      {isBuilder && (
        <div className="card flex flex-wrap items-center gap-2 p-4">
          <button
            type="button"
            disabled={busy}
            onClick={() => generate("en")}
            className="btn-primary min-h-[40px] text-xs sm:text-sm"
          >
            {busy ? t.generating : t.generateSummaryEn}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => generate("ta")}
            className="btn-dark min-h-[40px] text-xs sm:text-sm"
          >
            {busy ? t.generating : t.generateSummaryTa}
          </button>
        </div>
      )}

      {summaries.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">{t.noSummariesYet}</div>
      ) : (
        <div className="space-y-3">
          {summaries.map((s) => (
            <article key={s.id} className="card space-y-3 border-l-4 border-l-emerald-500 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                    {s.language === "ta" ? "தமிழ்" : "English"}
                  </span>
                  <span className="text-xs font-medium text-slate-600">
                    {formatDate(s.week_start, lang)} — {formatDate(s.week_end, lang)}
                  </span>
                </div>
                <time className="text-xs text-slate-400">{formatDateTime(s.created_at, lang)}</time>
              </div>

              <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                {s.summary_text}
              </p>

              {Array.isArray(s.highlights) && s.highlights.length > 0 && (
                <ul className="space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                  {s.highlights.map((h, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-0.5 text-emerald-600">•</span>
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
