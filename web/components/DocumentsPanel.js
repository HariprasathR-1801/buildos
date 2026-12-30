"use client";

import { useRef, useState } from "react";
import { API_URL, apiRequest, authHeaders, formatDateTime } from "@/lib/api";

export default function DocumentsPanel({ projectId, documents, role, lang, t, onChanged }) {
  const canUpload = role === "builder" || role === "engineer";
  const isBuilder = role === "builder";

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("plan");
  const [visibility, setVisibility] = useState("shared");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const inputRef = useRef(null);

  async function handleUpload(e) {
    e.preventDefault();
    if (!file || !title.trim()) return;
    setErr("");
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("title", title.trim());
      fd.append("category", category);
      fd.append("visibility", isBuilder ? visibility : "shared");
      fd.append("file", file);
      await apiRequest(`/projects/${projectId}/documents`, {
        method: "POST",
        body: fd,
        isFormData: true,
      });
      setTitle("");
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDownload(doc) {
    setErr("");
    try {
      const res = await fetch(`${API_URL}/documents/${doc.id}/download`, {
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.original_name || doc.title;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e2) {
      setErr(e2.message);
    }
  }

  async function handleDelete(docId) {
    setErr("");
    try {
      await apiRequest(`/projects/${projectId}/documents/${docId}`, { method: "DELETE" });
      await onChanged();
    } catch (e2) {
      setErr(e2.message);
    }
  }

  return (
    <div className="space-y-4">
      {err && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {err}
        </div>
      )}

      {canUpload && (
        <form onSubmit={handleUpload} className="card space-y-3 border-slate-200 p-5">
          <h2 className="text-base font-bold text-slate-900">{t.uploadDocTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder={t.docTitleLabel}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="input-field"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-field"
            >
              <option value="plan">{t.catPlan}</option>
              <option value="contract">{t.catContract}</option>
              <option value="permit">{t.catPermit}</option>
              <option value="invoice">{t.catInvoice}</option>
              <option value="report">{t.catReport}</option>
              <option value="other">{t.catOther}</option>
            </select>
            {isBuilder && (
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value)}
                className="input-field"
              >
                <option value="shared">{t.visibilityShared}</option>
                <option value="builder_only">{t.visibilityBuilderOnly}</option>
              </select>
            )}
            <input
              ref={inputRef}
              required
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-slate-600 file:mr-3 file:min-h-[40px] file:rounded-lg file:border-0 file:bg-slate-900 file:px-4 file:text-xs file:font-semibold file:text-white"
            />
          </div>
          <button type="submit" disabled={busy} className="btn-primary">
            {t.uploadBtn}
          </button>
        </form>
      )}

      {documents.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">{t.noDocsYet}</div>
      ) : (
        <div className="space-y-2.5">
          {documents.map((d) => (
            <article
              key={d.id}
              className="card flex flex-wrap items-center justify-between gap-3 p-4"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">{d.title}</h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                    {d.category}
                  </span>
                  {d.visibility === "builder_only" && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      {t.visibilityBuilderOnly}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {d.original_name} · {Math.max(1, Math.round((d.size_bytes || 0) / 1024))} KB · {formatDateTime(d.created_at, lang)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(d)}
                  className="btn-secondary min-h-[36px] px-3 py-1 text-xs"
                >
                  {t.downloadBtn}
                </button>
                {isBuilder && (
                  <button
                    type="button"
                    onClick={() => handleDelete(d.id)}
                    className="rounded-lg border border-red-200 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    {t.remove}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
