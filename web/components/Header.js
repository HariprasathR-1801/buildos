"use client";

import { getRoleLabel } from "@/lib/i18n";

const ROLE_STYLES = {
  builder: "bg-amber-400/20 text-amber-200 ring-amber-400/40",
  engineer: "bg-sky-400/20 text-sky-200 ring-sky-400/40",
  client: "bg-emerald-400/20 text-emerald-200 ring-emerald-400/40",
};

export default function Header({ user, lang, onToggleLang, onLogout, onHome, t }) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-brand-navy text-white shadow-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <button
          type="button"
          onClick={onHome}
          className="flex items-center gap-2.5 rounded-lg py-1 text-left transition hover:opacity-90"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-amber text-slate-950 shadow-inner">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" />
            </svg>
          </span>
          <div>
            <span className="block text-lg font-bold leading-none tracking-tight">BuildOS</span>
            <span className="hidden text-[11px] text-slate-400 sm:block">Construction OS · EN/தமிழ்</span>
          </div>
        </button>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onToggleLang}
            className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-800/80 px-3 text-xs font-semibold text-slate-100 transition hover:border-amber-400 hover:text-amber-300 sm:text-sm"
            aria-label="Switch language"
          >
            {lang === "en" ? "தமிழ்" : "English"}
          </button>

          {user && (
            <>
              <div className="hidden items-center gap-2 rounded-lg bg-slate-800/60 px-3 py-1.5 sm:flex">
                <span className="max-w-[140px] truncate text-sm font-medium text-slate-100">
                  {user.name}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                    ROLE_STYLES[user.role] || ROLE_STYLES.client
                  }`}
                >
                  {getRoleLabel(user.role, t)}
                </span>
              </div>

              <button
                type="button"
                onClick={onLogout}
                className="min-h-[38px] rounded-lg border border-slate-700 px-3 text-xs font-medium text-slate-200 transition hover:border-red-400/60 hover:bg-red-500/10 hover:text-red-200 sm:text-sm"
              >
                {t.logout}
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
