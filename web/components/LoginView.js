"use client";

import { useState } from "react";

export default function LoginView({ t, onLogin }) {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onLogin(phone, password);
    } catch (err) {
      setError(err.message || "Could not log in. Check your phone and password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 lg:grid-cols-12 lg:items-center lg:py-16">
      {/* Left branding panel */}
      <div className="space-y-6 lg:col-span-7">
        <div className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3.5 py-1 text-xs font-semibold text-amber-900">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          English · தமிழ்
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          {t.brandTagline}
        </h1>
        <p className="max-w-xl text-base leading-relaxed text-slate-600">
          {t.loginSubtitle}
        </p>

        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { role: t.roleBuilder, note: t.builderAccessNote, accent: "border-l-amber-500" },
            { role: t.roleEngineer, note: t.engineerAccessNote, accent: "border-l-sky-500" },
            { role: t.roleClient, note: t.clientAccessNote, accent: "border-l-emerald-500" },
          ].map((item) => (
            <div
              key={item.role}
              className={`rounded-lg border border-slate-200 border-l-4 ${item.accent} bg-white p-3.5 shadow-sm`}
            >
              <p className="text-sm font-semibold text-slate-900">{item.role}</p>
              <p className="mt-1 text-xs leading-snug text-slate-600">{item.note}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Right login card */}
      <div className="lg:col-span-5">
        <div className="card p-6 sm:p-7">
          <h2 className="text-xl font-bold text-slate-900">{t.loginTitle}</h2>
          <p className="mt-1 text-sm text-slate-500">{t.phonePlaceholder}</p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="login-phone" className="mb-1.5 block text-sm font-medium text-slate-700">
                {t.phone}
              </label>
              <input
                id="login-phone"
                type="tel"
                required
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.phonePlaceholder}
                className="input-field"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium text-slate-700">
                {t.password}
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t.passwordPlaceholder}
                className="input-field"
              />
            </div>

            <button type="submit" disabled={busy} className="btn-primary w-full text-base">
              {busy ? t.loggingIn : t.login}
            </button>
          </form>

          <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
            <p className="font-semibold text-slate-700">{t.demoHintTitle}</p>
            <div className="mt-2 space-y-1 font-mono text-[11px]">
              <div className="flex justify-between">
                <span>{t.roleBuilder}:</span>
                <span>9000000001 / password123</span>
              </div>
              <div className="flex justify-between">
                <span>{t.roleEngineer}:</span>
                <span>9000000002 / password123</span>
              </div>
              <div className="flex justify-between">
                <span>{t.roleClient}:</span>
                <span>9000000003 / password123</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
