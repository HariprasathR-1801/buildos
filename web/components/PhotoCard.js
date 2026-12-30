"use client";

import { useEffect, useState } from "react";
import { API_URL, authHeaders } from "@/lib/api";

export default function PhotoCard({ photoId, onPreview, t }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = null;

    fetch(`${API_URL}/photos/${photoId}`, { headers: authHeaders() })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load photo");
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoId]);

  if (failed) {
    return (
      <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-100 text-xs text-slate-500">
        {t?.photoUnavailable || "Photo unavailable"}
      </div>
    );
  }

  if (!src) {
    return <div className="h-44 animate-pulse rounded-lg bg-slate-200" />;
  }

  return (
    <button
      type="button"
      onClick={() => onPreview?.(src)}
      className="group relative block h-44 w-full overflow-hidden rounded-lg bg-slate-200 text-left"
    >
      <img
        src={src}
        alt="Site progress photo"
        className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
      />
      <span className="absolute bottom-2 right-2 rounded bg-slate-900/70 px-2 py-0.5 text-[11px] font-medium text-white opacity-0 transition group-hover:opacity-100">
        {t?.photoZoom || "Zoom"}
      </span>
    </button>
  );
}
