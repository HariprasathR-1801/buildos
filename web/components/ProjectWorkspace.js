"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  apiRequest,
  formatDate,
  formatDateTime,
  formatINR,
  getToken,
  getWsUrl,
} from "@/lib/api";
import { getRoleLabel, getStatusLabel } from "@/lib/i18n";
import {
  enqueueOfflineUpdate,
  listQueuedUpdates,
  makeClientUuid,
  syncQueuedUpdates,
} from "@/lib/offlineQueue";
import PhotoCard from "./PhotoCard";
import PhasesPanel from "./PhasesPanel";
import FinanceOpsPanel from "./FinanceOpsPanel";
import PlansPanel from "./PlansPanel";
import ApprovalsPanel from "./ApprovalsPanel";
import InvoicesPanel from "./InvoicesPanel";
import DocumentsPanel from "./DocumentsPanel";
import WeeklySummaryPanel from "./WeeklySummaryPanel";

const MAX_PHOTOS = 5;
const MAX_BYTES = 8 * 1024 * 1024;

export default function ProjectWorkspace({
  projectId,
  user,
  team,
  lang,
  t,
  onBack,
  onDashboardChanged,
}) {
  const isBuilder = user.role === "builder";
  const isEngineer = user.role === "engineer";

  const [tab, setTab] = useState("updates");
  const [detail, setDetail] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [messages, setMessages] = useState([]);
  const [phases, setPhases] = useState([]);
  const [budgetSummary, setBudgetSummary] = useState(null);
  const [materials, setMaterials] = useState([]);
  const [supplierRates, setSupplierRates] = useState([]);
  const [labour, setLabour] = useState([]);
  const [notificationsData, setNotificationsData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [rates, setRates] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [wsLive, setWsLive] = useState(false);

  // Offline & Sync state
  const [isOnline, setIsOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  // Voice-to-text state
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);

  // Update composer state (Engineer)
  const [note, setNote] = useState("");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [posting, setPosting] = useState(false);
  const [updateMsg, setUpdateMsg] = useState(null);
  const fileInputRef = useRef(null);

  // Chat state
  const [chatText, setChatText] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const chatEndRef = useRef(null);

  // Team assignment state (Builder)
  const [assignPhone, setAssignPhone] = useState("");
  const [selectedTeamPhone, setSelectedTeamPhone] = useState("");
  const [teamMsg, setTeamMsg] = useState(null);
  const [assigning, setAssigning] = useState(false);

  // Photo lightbox
  const [lightboxSrc, setLightboxSrc] = useState(null);

  const loadAll = useCallback(async () => {
    const requests = [
      apiRequest(`/projects/${projectId}`),
      apiRequest(`/projects/${projectId}/updates`),
      apiRequest(`/projects/${projectId}/messages`),
      apiRequest(`/projects/${projectId}/phases`),
      apiRequest(`/projects/${projectId}/plans`),
      apiRequest(`/projects/${projectId}/approvals`),
      apiRequest(`/projects/${projectId}/documents`),
      apiRequest(`/projects/${projectId}/weekly-summaries`),
    ];
    if (user.role !== "engineer") {
      requests.push(apiRequest(`/projects/${projectId}/invoices`));
    }
    if (isBuilder) {
      requests.push(
        apiRequest(`/projects/${projectId}/activity`),
        apiRequest(`/projects/${projectId}/budget-summary`),
        apiRequest(`/projects/${projectId}/materials`),
        apiRequest(`/projects/${projectId}/supplier-rates`),
        apiRequest(`/projects/${projectId}/labour`),
        apiRequest(`/projects/${projectId}/notifications`),
        apiRequest(`/rates`)
      );
    }
    const results = await Promise.all(requests);
    let idx = 0;
    setDetail(results[idx++]);
    setUpdates(results[idx++]);
    setMessages(results[idx++]);
    setPhases(results[idx++]);
    setPlans(results[idx++]);
    setApprovals(results[idx++]);
    setDocuments(results[idx++]);
    setSummaries(results[idx++]);
    if (user.role !== "engineer") {
      setInvoices(results[idx++]);
    }
    if (isBuilder) {
      setActivity(results[idx++]);
      setBudgetSummary(results[idx++]);
      setMaterials(results[idx++]);
      setSupplierRates(results[idx++]);
      setLabour(results[idx++]);
      setNotificationsData(results[idx++]);
      setRates(results[idx++]);
    }
  }, [projectId, isBuilder, user.role]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    loadAll()
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [loadAll]);

  // Real-time WebSocket connection for instant updates & chat
  useEffect(() => {
    let ws;
    let closedByUser = false;
    let reconnectTimer;
    let pingTimer;

    function connect() {
      const token = getToken();
      if (!token) return;
      ws = new WebSocket(getWsUrl(`/projects/${projectId}/chat`));

      ws.onopen = () => {
        ws.send(token);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send("ping");
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "connected") {
            setWsLive(true);
            return;
          }
        } catch {
          // Non-JSON refresh message fallback
        }
        loadAll().catch(() => {});
      };

      ws.onclose = () => {
        setWsLive(false);
        clearInterval(pingTimer);
        if (!closedByUser) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      closedByUser = true;
      clearTimeout(reconnectTimer);
      clearInterval(pingTimer);
      if (ws) ws.close();
    };
  }, [projectId, loadAll]);

  // Auto-scroll chat to newest message
  useEffect(() => {
    if (tab === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, tab]);

  // Build local thumbnails for selected photos
  useEffect(() => {
    const urls = selectedFiles.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [selectedFiles]);

  const refreshQueue = useCallback(async () => {
    const q = await listQueuedUpdates(projectId);
    setQueuedCount(q.length);
  }, [projectId]);

  const handleSyncQueue = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await syncQueuedUpdates(projectId);
      setQueuedCount(res.remaining);
      if (res.synced > 0) {
        setUpdateMsg({ type: "ok", text: `${res.synced} ${t.syncedMsg}` });
        await loadAll();
        onDashboardChanged?.();
      }
    } finally {
      setSyncing(false);
    }
  }, [projectId, t.syncedMsg, loadAll, onDashboardChanged]);

  // Monitor online/offline status and auto-sync queued updates when back online
  useEffect(() => {
    refreshQueue();
    const onOnline = () => {
      setIsOnline(true);
      handleSyncQueue().catch(() => {});
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
      }
    };
  }, [refreshQueue, handleSyncQueue]);

  function toggleVoiceInput() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const SpeechRecognition =
      typeof window !== "undefined" &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRecognition) {
      setUpdateMsg({ type: "err", text: t.voiceUnsupported });
      return;
    }
    setUpdateMsg(null);
    const rec = new SpeechRecognition();
    rec.lang = lang === "ta" ? "ta-IN" : "en-IN";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event) => {
      const spoken = Array.from(event.results)
        .map((r) => r[0]?.transcript || "")
        .join(" ")
        .trim();
      if (spoken) {
        setNote((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  function handleFileChange(e) {
    setUpdateMsg(null);
    const list = Array.from(e.target.files || []);
    if (list.length > MAX_PHOTOS) {
      setUpdateMsg({ type: "err", text: t.tooManyPhotos });
      e.target.value = "";
      return;
    }
    for (const file of list) {
      const extOk = /\.(jpe?g|png|webp)$/i.test(file.name || "");
      const typeOk = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
      if (!typeOk && !extOk) {
        setUpdateMsg({ type: "err", text: "Only JPG, PNG, and WebP photos are supported." });
        e.target.value = "";
        return;
      }
      if (file.size > MAX_BYTES) {
        setUpdateMsg({ type: "err", text: t.photoTooLarge });
        e.target.value = "";
        return;
      }
    }
    setSelectedFiles(list);
  }

  async function handlePostUpdate(e) {
    e.preventDefault();
    setUpdateMsg(null);
    if (!note.trim() && selectedFiles.length === 0) {
      setUpdateMsg({ type: "err", text: t.updateNeedContent });
      return;
    }
    setPosting(true);
    const clientUuid = makeClientUuid();

    if (!navigator.onLine) {
      try {
        await enqueueOfflineUpdate(projectId, note.trim(), selectedFiles, clientUuid);
        setNote("");
        setSelectedFiles([]);
        if (fileInputRef.current) fileInputRef.current.value = "";
        await refreshQueue();
        setUpdateMsg({ type: "ok", text: t.savedOfflineMsg });
      } catch (err) {
        setUpdateMsg({ type: "err", text: err.message });
      } finally {
        setPosting(false);
      }
      return;
    }

    try {
      const formData = new FormData();
      formData.append("note", note.trim());
      formData.append("client_uuid", clientUuid);
      selectedFiles.forEach((file) => formData.append("photos", file));
      await apiRequest(`/projects/${projectId}/updates`, {
        method: "POST",
        body: formData,
        isFormData: true,
      });
      setNote("");
      setSelectedFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setUpdateMsg({ type: "ok", text: t.updatePosted });
      await loadAll();
      onDashboardChanged?.();
    } catch (err) {
      // Fallback to offline queue if the network dropped mid-submit
      if (!err.status) {
        await enqueueOfflineUpdate(projectId, note.trim(), selectedFiles, clientUuid);
        setNote("");
        setSelectedFiles([]);
        if (fileInputRef.current) fileInputRef.current.value = "";
        await refreshQueue();
        setUpdateMsg({ type: "ok", text: t.savedOfflineMsg });
      } else {
        setUpdateMsg({ type: "err", text: err.message });
      }
    } finally {
      setPosting(false);
    }
  }

  async function handleSendChat(e) {
    e.preventDefault();
    const text = chatText.trim();
    if (!text) return;
    setSendingChat(true);
    try {
      await apiRequest(`/projects/${projectId}/messages`, {
        method: "POST",
        body: { body: text },
      });
      setChatText("");
      await loadAll();
    } catch (err) {
      alert(err.message);
    } finally {
      setSendingChat(false);
    }
  }

  async function handleAssign(e) {
    e.preventDefault();
    const phone = (selectedTeamPhone || assignPhone).trim();
    if (!phone) return;
    setAssigning(true);
    setTeamMsg(null);
    try {
      const res = await apiRequest(`/projects/${projectId}/members`, {
        method: "POST",
        body: { phone },
      });
      setAssignPhone("");
      setSelectedTeamPhone("");
      setTeamMsg({
        type: "ok",
        text: res.already_assigned ? t.alreadyAssigned : t.assignedOk,
      });
      await loadAll();
      onDashboardChanged?.();
    } catch (err) {
      setTeamMsg({ type: "err", text: err.message });
    } finally {
      setAssigning(false);
    }
  }

  async function handleRemove(memberId) {
    setTeamMsg(null);
    try {
      await apiRequest(`/projects/${projectId}/members/${memberId}`, { method: "DELETE" });
      setTeamMsg({ type: "ok", text: t.removedOk });
      await loadAll();
      onDashboardChanged?.();
    } catch (err) {
      setTeamMsg({ type: "err", text: err.message });
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-40 animate-pulse rounded bg-slate-200" />
        <div className="h-32 animate-pulse rounded-xl bg-slate-200" />
        <div className="h-64 animate-pulse rounded-xl bg-slate-200" />
      </div>
    );
  }

  const project = detail?.project;
  const members = detail?.members || [];
  const builder = detail?.builder;
  const assignedIds = new Set(members.map((m) => m.id));
  const unassignedTeam = (team || []).filter((m) => !assignedIds.has(m.id));

  const tabs = [
    { id: "timeline", label: `${t.tabTimeline} (${phases.length})` },
    { id: "plans", label: `${t.tabPlans} (${plans.length})` },
    { id: "updates", label: `${t.tabUpdates} (${updates.length})` },
    { id: "summary", label: `${t.tabWeeklySummary} (${summaries.length})` },
    { id: "approvals", label: `${t.tabApprovals} (${approvals.length})` },
    { id: "documents", label: `${t.tabDocuments} (${documents.length})` },
    { id: "chat", label: `${t.tabChat} (${messages.length})` },
    { id: "team", label: `${t.tabTeam} (${members.length + (builder ? 1 : 0)})` },
  ];
  if (user.role !== "engineer") {
    tabs.splice(4, 0, { id: "invoices", label: `${t.tabInvoices} (${invoices.length})` });
  }
  if (isBuilder) {
    tabs.push({ id: "budget", label: t.tabBudgetOps });
    tabs.push({ id: "activity", label: t.tabActivity });
  }

  return (
    <div className="space-y-5">
      {/* Back button + Project Header */}
      <button type="button" onClick={onBack} className="btn-secondary min-h-[38px] px-3 py-1.5 text-xs">
        ← {t.backToDashboard}
      </button>

      {project && (
        <section className="card p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold text-slate-900">{project.name}</h1>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  {getStatusLabel(project.status, t)}
                </span>
              </div>
              {project.location && <p className="mt-1 text-sm text-slate-500">{project.location}</p>}
              {(project.start_date || project.end_date) && (
                <p className="mt-1 text-xs text-slate-500">
                  {formatDate(project.start_date, lang)} — {formatDate(project.end_date, lang)}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {isBuilder && project.budget !== undefined && (
                <div className="rounded-lg bg-slate-900 px-4 py-2 text-white">
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                    {t.budget}
                  </span>
                  <span className="text-base font-bold">{formatINR(project.budget)}</span>
                </div>
              )}
              <div
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  isOnline ? "bg-emerald-50 text-emerald-700" : "bg-amber-100 text-amber-900"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${isOnline ? "bg-emerald-500" : "bg-amber-500"}`}
                />
                {isOnline ? t.onlineBadge : t.offlineBadge}
              </div>
              <div
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  wsLive ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-500"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${wsLive ? "bg-sky-500" : "bg-slate-400"}`}
                />
                {wsLive ? t.liveConnected : t.liveConnecting}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`min-h-[42px] shrink-0 rounded-lg px-4 text-sm font-semibold transition ${
              tab === item.id
                ? "bg-brand-navy text-white shadow-sm"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 0: TIMELINE / PROMISE TRACKER (All roles; Client view-only) */}
      {tab === "timeline" && (
        <PhasesPanel
          projectId={projectId}
          phases={phases}
          role={user.role}
          lang={lang}
          t={t}
          onChanged={async () => {
            await loadAll();
            onDashboardChanged?.();
          }}
        />
      )}

      {/* TAB: PLANS & BOQ (All roles; Client sees no unit rates) */}
      {tab === "plans" && (
        <PlansPanel
          projectId={projectId}
          plans={plans}
          rates={rates}
          role={user.role}
          lang={lang}
          t={t}
          onChanged={loadAll}
        />
      )}

      {/* TAB: APPROVALS (All roles; Client decides) */}
      {tab === "approvals" && (
        <ApprovalsPanel
          projectId={projectId}
          approvals={approvals}
          role={user.role}
          lang={lang}
          t={t}
          onChanged={loadAll}
        />
      )}

      {/* TAB: INVOICES (Builder & Client only) */}
      {tab === "invoices" && user.role !== "engineer" && (
        <InvoicesPanel
          projectId={projectId}
          invoices={invoices}
          role={user.role}
          lang={lang}
          t={t}
          onChanged={loadAll}
        />
      )}

      {/* TAB: DOCUMENTS (All roles; RLS hides builder_only) */}
      {tab === "documents" && (
        <DocumentsPanel
          projectId={projectId}
          documents={documents}
          role={user.role}
          lang={lang}
          t={t}
          onChanged={loadAll}
        />
      )}

      {/* TAB: WEEKLY SUMMARY (All roles; zero cost details) */}
      {tab === "summary" && (
        <WeeklySummaryPanel
          projectId={projectId}
          summaries={summaries}
          role={user.role}
          lang={lang}
          t={t}
          onChanged={loadAll}
        />
      )}

      {/* TAB 1: SITE UPDATES */}
      {tab === "updates" && (
        <div className="space-y-4">
          {queuedCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
              <span>
                {queuedCount} {t.queuedUpdatesLabel}
              </span>
              <button
                type="button"
                disabled={syncing || !isOnline}
                onClick={handleSyncQueue}
                className="btn-primary min-h-[34px] px-3 py-1 text-xs"
              >
                {syncing ? t.syncing : t.syncNow}
              </button>
            </div>
          )}

          {(isEngineer || isBuilder) && (
            <form onSubmit={handlePostUpdate} className="card space-y-3 border-sky-200 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">{t.postUpdateTitle}</h2>
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition ${
                    listening
                      ? "border-red-400 bg-red-50 text-red-700"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span>{listening ? t.voiceStop : t.voiceStart}</span>
                  <span className="text-[10px] opacity-70">{lang === "ta" ? "TA" : "EN"}</span>
                </button>
              </div>
              {listening && (
                <p className="text-xs font-medium text-sky-700">{t.voiceListening}</p>
              )}
              {updateMsg && (
                <p
                  role={updateMsg.type === "err" ? "alert" : "status"}
                  className={`rounded-lg px-3 py-2 text-sm ${
                    updateMsg.type === "err"
                      ? "bg-red-50 text-red-700"
                      : "bg-emerald-50 text-emerald-800"
                  }`}
                >
                  {updateMsg.text}
                </p>
              )}
              <textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t.updateNotePlaceholder}
                className="input-field resize-none py-3"
              />
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-600">
                  Add photos (JPG, PNG, or WebP — up to 5, max 8 MB each)
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  multiple
                  onChange={handleFileChange}
                  className="block w-full text-sm text-slate-600 file:mr-3 file:min-h-[40px] file:cursor-pointer file:rounded-lg file:border-0 file:bg-slate-900 file:px-4 file:text-xs file:font-semibold file:text-white hover:file:bg-slate-800"
                />
                {selectedFiles.length > 0 && (
                  <p className="mt-1.5 text-xs font-medium text-emerald-700">
                    {selectedFiles.length} {t.selectedPhotos}
                  </p>
                )}
                {previews.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {previews.map((src, idx) => (
                      <img
                        key={src}
                        src={src}
                        alt={`Selected ${idx + 1}`}
                        className="h-20 w-full rounded-lg border border-slate-200 object-cover"
                      />
                    ))}
                  </div>
                )}
              </div>
              <button type="submit" disabled={posting} className="btn-primary w-full sm:w-auto">
                {posting ? t.posting : t.postUpdate}
              </button>
            </form>
          )}

          {updates.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">{t.noUpdatesFeed}</div>
          ) : (
            <div className="space-y-4">
              {updates.map((upd) => (
                <article key={upd.id} className="card space-y-3 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{upd.name}</span>
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                        {getRoleLabel(upd.role || "engineer", t)}
                      </span>
                    </div>
                    <time className="text-xs text-slate-500">
                      {formatDateTime(upd.created_at, lang)}
                    </time>
                  </div>
                  {upd.note && (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                      {upd.note}
                    </p>
                  )}
                  {upd.photos?.length > 0 && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {upd.photos.map((photoId) => (
                        <PhotoCard key={photoId} photoId={photoId} onPreview={setLightboxSrc} t={t} />
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: REAL-TIME CHAT */}
      {tab === "chat" && (
        <section className="card flex flex-col overflow-hidden">
          <div className="max-h-[460px] min-h-[280px] space-y-3 overflow-y-auto bg-slate-50 p-4">
            {messages.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">{t.noMessages}</p>
            ) : (
              messages.map((m) => {
                const mine = m.author_id === user.id;
                const badgeClass =
                  m.role === "builder"
                    ? "bg-amber-100 text-amber-800"
                    : m.role === "engineer"
                    ? "bg-sky-100 text-sky-800"
                    : "bg-emerald-100 text-emerald-800";
                return (
                  <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 shadow-sm sm:max-w-[70%] ${
                        mine ? "bg-brand-navy text-white" : "border border-slate-200 bg-white text-slate-900"
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-2 text-[11px]">
                        <span className={`font-semibold ${mine ? "text-amber-300" : "text-slate-700"}`}>
                          {mine ? t.you : m.name}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            mine ? "bg-white/15 text-white" : badgeClass
                          }`}
                        >
                          {getRoleLabel(m.role, t)}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.body}</p>
                      <p className={`mt-1 text-right text-[10px] ${mine ? "text-slate-300" : "text-slate-400"}`}>
                        {formatDateTime(m.created_at, lang)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSendChat} className="flex gap-2 border-t border-slate-200 bg-white p-3">
            <input
              type="text"
              maxLength={2000}
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder={t.chatPlaceholder}
              className="input-field"
            />
            <button type="submit" disabled={sendingChat || !chatText.trim()} className="btn-primary shrink-0">
              {t.send}
            </button>
          </form>
        </section>
      )}

      {/* TAB 3: TEAM */}
      {tab === "team" && (
        <div className="space-y-4">
          {isBuilder && (
            <form onSubmit={handleAssign} className="card space-y-3 border-amber-200 p-5">
              <h2 className="text-base font-bold text-slate-900">{t.assignMemberTitle}</h2>
              {teamMsg && (
                <p
                  role={teamMsg.type === "err" ? "alert" : "status"}
                  className={`rounded-lg px-3 py-2 text-sm ${
                    teamMsg.type === "err"
                      ? "bg-red-50 text-red-700"
                      : "bg-emerald-50 text-emerald-800"
                  }`}
                >
                  {teamMsg.text}
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    {t.selectFromTeam}
                  </label>
                  <select
                    value={selectedTeamPhone}
                    onChange={(e) => {
                      setSelectedTeamPhone(e.target.value);
                      if (e.target.value) setAssignPhone("");
                    }}
                    className="input-field"
                  >
                    <option value="">{t.chooseOption}</option>
                    {unassignedTeam.map((m) => (
                      <option key={m.id} value={m.phone}>
                        {m.name} ({getRoleLabel(m.role, t)}) — {m.phone}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    {t.orAssignByPhone}
                  </label>
                  <input
                    type="tel"
                    value={assignPhone}
                    onChange={(e) => {
                      setAssignPhone(e.target.value);
                      if (e.target.value) setSelectedTeamPhone("");
                    }}
                    placeholder="9000000002"
                    className="input-field"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={assigning || (!selectedTeamPhone && !assignPhone.trim())}
                className="btn-primary"
              >
                {assigning ? t.assigning : t.assign}
              </button>
            </form>
          )}

          <section className="card space-y-3 p-5">
            {builder && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {t.projectBuilder}
                </h3>
                <div className="mt-2 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/50 px-4 py-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900">{builder.name}</p>
                    <p className="text-xs text-slate-600">{builder.phone}</p>
                  </div>
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                    {t.roleBuilder}
                  </span>
                </div>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                {t.assignedMembers}
              </h3>
              {members.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">{t.noMembersAssigned}</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {members.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">{m.name}</p>
                        <p className="text-xs text-slate-500">{m.phone}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            m.role === "engineer"
                              ? "bg-sky-100 text-sky-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {getRoleLabel(m.role, t)}
                        </span>
                        {isBuilder && (
                          <button
                            type="button"
                            onClick={() => handleRemove(m.id)}
                            className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            {t.remove}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB: BUDGET & OPS (Builder only) */}
      {tab === "budget" && isBuilder && (
        <FinanceOpsPanel
          projectId={projectId}
          budgetSummary={budgetSummary}
          materials={materials}
          supplierRates={supplierRates}
          labour={labour}
          notificationsData={notificationsData}
          lang={lang}
          t={t}
          onChanged={async () => {
            await loadAll();
            onDashboardChanged?.();
          }}
        />
      )}

      {/* TAB 4: ACTIVITY LOG (Builder only) */}
      {tab === "activity" && isBuilder && (
        <section className="card p-5">
          {activity.length === 0 ? (
            <p className="text-sm text-slate-500">{t.noActivity}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {activity.map((a) => (
                <li key={a.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-slate-800">
                    <span className="font-semibold text-slate-900">{a.name || "System"}</span>{" "}
                    {a.action}
                  </p>
                  <time className="text-xs text-slate-400">
                    {formatDateTime(a.created_at, lang)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Fullscreen Photo Lightbox */}
      {lightboxSrc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setLightboxSrc(null)}
        >
          <div className="relative max-h-[90vh] max-w-4xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxSrc(null)}
              className="absolute -top-11 right-0 rounded-lg bg-white/15 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/25"
            >
              {t.closeLightbox}
            </button>
            <img
              src={lightboxSrc}
              alt="Full site photo"
              className="max-h-[85vh] w-auto rounded-lg shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
