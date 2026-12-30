"use client";

import { useCallback, useEffect, useState } from "react";
import Header from "@/components/Header";
import LoginView from "@/components/LoginView";
import BuilderDashboard from "@/components/BuilderDashboard";
import EngineerDashboard from "@/components/EngineerDashboard";
import ClientDashboard from "@/components/ClientDashboard";
import ProjectWorkspace from "@/components/ProjectWorkspace";
import { apiRequest, getToken, setToken } from "@/lib/api";
import { TRANSLATIONS } from "@/lib/i18n";

export default function HomePage() {
  const [lang, setLang] = useState("en");
  const [booting, setBooting] = useState(true);
  const [dashboard, setDashboard] = useState(null);
  const [team, setTeam] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [globalError, setGlobalError] = useState("");

  const t = TRANSLATIONS[lang] || TRANSLATIONS.en;

  const loadWorkspace = useCallback(async () => {
    const dash = await apiRequest("/dashboard");
    setDashboard(dash);
    if (dash.user?.language === "ta" || dash.user?.language === "en") {
      setLang(dash.user.language);
    }
    if (dash.user?.role === "builder") {
      const users = await apiRequest("/users");
      setTeam(users);
    } else {
      setTeam([]);
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      setBooting(false);
      return;
    }
    loadWorkspace()
      .catch(() => {
        setToken(null);
        setDashboard(null);
      })
      .finally(() => setBooting(false));
  }, [loadWorkspace]);

  async function handleLogin(phone, password) {
    setGlobalError("");
    const res = await apiRequest("/auth/login", {
      method: "POST",
      body: { phone, password },
    });
    setToken(res.token);
    await loadWorkspace();
  }

  function handleLogout() {
    setToken(null);
    setDashboard(null);
    setTeam([]);
    setSelectedProjectId(null);
    setGlobalError("");
  }

  async function handleToggleLang() {
    const next = lang === "en" ? "ta" : "en";
    setLang(next);
    if (dashboard?.user) {
      try {
        await apiRequest("/auth/me/language", {
          method: "PATCH",
          body: { language: next },
        });
      } catch {
        // Keep local toggle even if offline briefly
      }
    }
  }

  const user = dashboard?.user || null;

  return (
    <div className="min-h-screen bg-brand-surface">
      <Header
        user={user}
        lang={lang}
        onToggleLang={handleToggleLang}
        onLogout={handleLogout}
        onHome={() => setSelectedProjectId(null)}
        t={t}
      />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        {globalError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {globalError}
          </div>
        )}

        {booting ? (
          <div className="space-y-4 py-8">
            <div className="h-8 w-56 animate-pulse rounded bg-slate-200" />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="h-44 animate-pulse rounded-xl bg-slate-200" />
              <div className="h-44 animate-pulse rounded-xl bg-slate-200" />
            </div>
          </div>
        ) : !user ? (
          <LoginView t={t} onLogin={handleLogin} />
        ) : selectedProjectId ? (
          <ProjectWorkspace
            projectId={selectedProjectId}
            user={user}
            team={team}
            lang={lang}
            t={t}
            onBack={() => setSelectedProjectId(null)}
            onDashboardChanged={() => loadWorkspace().catch(() => {})}
          />
        ) : user.role === "builder" ? (
          <BuilderDashboard
            projects={dashboard.projects}
            summary={dashboard.summary}
            team={team}
            lang={lang}
            t={t}
            onOpenProject={setSelectedProjectId}
            onRefresh={loadWorkspace}
          />
        ) : user.role === "engineer" ? (
          <EngineerDashboard
            projects={dashboard.projects}
            lang={lang}
            t={t}
            onOpenProject={setSelectedProjectId}
          />
        ) : (
          <ClientDashboard
            projects={dashboard.projects}
            lang={lang}
            t={t}
            onOpenProject={setSelectedProjectId}
          />
        )}
      </main>
    </div>
  );
}
