"use client";

import { useState } from "react";

export default function CadPreview({ layout, initialMode = "2d", onClose }) {
  const [mode, setMode] = useState(initialMode);
  const [rotZ, setRotZ] = useState(-35);
  const [tiltX, setTiltX] = useState(55);
  const [showWalls, setShowWalls] = useState(true);
  const [activeFloor, setActiveFloor] = useState(1);

  if (!layout || !Array.isArray(layout.rooms)) return null;

  const { width_ft, length_ft, floors = 1, facing = "east", rooms } = layout;

  // 2D SVG scaling
  const scale = 14;
  const pad = 42;
  const svgW = Math.max(360, Math.round(width_ft * scale + pad * 2));
  const svgH = Math.max(420, Math.round(length_ft * scale + pad * 2));

  // 3D CSS scaling (fit comfortably in container)
  const s3 = Math.min(8.5, 290 / Math.max(width_ft, length_ft));
  const boxW = width_ft * s3;
  const boxH = length_ft * s3;
  const wallH = showWalls ? 34 : 8;

  return (
    <div className="space-y-3 rounded-xl border border-sky-200 bg-slate-900 p-4 text-white shadow-inner">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("2d")}
            className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition ${
              mode === "2d" ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-200 hover:bg-slate-700"
            }`}
          >
            2D Floor Plan
          </button>
          <button
            type="button"
            onClick={() => setMode("3d")}
            className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition ${
              mode === "3d" ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-200 hover:bg-slate-700"
            }`}
          >
            3D Isometric View
          </button>
          <span className="rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
            DRAFT · {width_ft} × {length_ft} ft · {facing.toUpperCase()} facing
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
        >
          Close
        </button>
      </div>

      {/* 2D ARCHITECTURAL SVG */}
      {mode === "2d" && (
        <div className="overflow-x-auto rounded-lg bg-white p-3 text-slate-900">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="mx-auto block w-full max-w-[540px]"
            role="img"
            aria-label={`2D floor plan ${width_ft} by ${length_ft} feet`}
          >
            {/* Outer plot dimension labels */}
            <text x={svgW / 2} y={20} textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f172a">
              {width_ft} ft  ({facing.toUpperCase()} MAIN ENTRANCE ▲)
            </text>
            <text
              x={16}
              y={svgH / 2}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fill="#0f172a"
              transform={`rotate(-90 16 ${svgH / 2})`}
            >
              {length_ft} ft
            </text>

            {/* Compass badge */}
            <g transform={`translate(${svgW - 34}, 24)`}>
              <circle r="14" fill="#0f172a" />
              <text textAnchor="middle" y="4" fontSize="10" fontWeight="700" fill="#fbbf24">
                N ↑
              </text>
            </g>

            {/* Plot outer wall */}
            <rect
              x={pad}
              y={pad}
              width={width_ft * scale}
              height={length_ft * scale}
              fill="#f8fafc"
              stroke="#0f172a"
              strokeWidth="4"
            />

            {/* Rooms */}
            {rooms.map((r) => {
              const rx = pad + r.x * scale;
              const ry = pad + r.y * scale;
              const rw = r.w * scale;
              const rh = r.h * scale;
              return (
                <g key={r.id}>
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill={r.color || "#f1f5f9"}
                    stroke="#0f172a"
                    strokeWidth="2"
                  />
                  {/* Door notch indicator */}
                  <line
                    x1={rx + rw / 2 - 8}
                    y1={ry}
                    x2={rx + rw / 2 + 8}
                    y2={ry}
                    stroke="#ffffff"
                    strokeWidth="3"
                  />
                  <text
                    x={rx + rw / 2}
                    y={ry + rh / 2 - 4}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill="#0f172a"
                  >
                    {r.name}
                  </text>
                  <text
                    x={rx + rw / 2}
                    y={ry + rh / 2 + 12}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#334155"
                  >
                    {r.w} × {r.h} ft
                  </text>
                </g>
              );
            })}

            {/* Watermark */}
            <text
              x={svgW / 2}
              y={svgH - 12}
              textAnchor="middle"
              fontSize="10"
              fill="#64748b"
            >
              BuildOS Parametric Draft · Verify with licensed Engineer/Architect before construction
            </text>
          </svg>
        </div>
      )}

      {/* 3D INTERACTIVE ISOMETRIC VIEW */}
      {mode === "3d" && (
        <div className="space-y-3">
          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setRotZ((v) => v - 25)}
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-slate-100 hover:bg-slate-700"
            >
              ↺ Rotate Left
            </button>
            <button
              type="button"
              onClick={() => setRotZ((v) => v + 25)}
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-slate-100 hover:bg-slate-700"
            >
              ↻ Rotate Right
            </button>
            <button
              type="button"
              onClick={() => setTiltX((v) => (v === 55 ? 38 : 55))}
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-slate-100 hover:bg-slate-700"
            >
              Tilt: {tiltX}°
            </button>
            <button
              type="button"
              onClick={() => setShowWalls((v) => !v)}
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-amber-300 hover:bg-slate-700"
            >
              {showWalls ? "Low Walls (Cutaway)" : "Raise Walls"}
            </button>
            {floors > 1 && (
              <div className="flex items-center gap-1">
                {Array.from({ length: floors }, (_, i) => i + 1).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setActiveFloor(f)}
                    className={`rounded-lg px-2.5 py-1.5 font-semibold ${
                      activeFloor === f ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    Floor {f}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 3D Stage */}
          <div
            className="relative flex min-h-[360px] items-center justify-center overflow-hidden rounded-lg bg-gradient-to-b from-slate-800 to-slate-950 p-6"
            style={{ perspective: "900px" }}
          >
            <div
              className="relative transition-transform duration-500 ease-out"
              style={{
                width: `${boxW}px`,
                height: `${boxH}px`,
                transformStyle: "preserve-3d",
                transform: `rotateX(${tiltX}deg) rotateZ(${rotZ}deg)`,
              }}
            >
              {/* Concrete base slab */}
              <div
                className="absolute inset-0 rounded-sm border-2 border-slate-500 bg-slate-300 shadow-2xl"
                style={{ transform: "translateZ(-6px)" }}
              />

              {/* Extruded 3D rooms */}
              {rooms.map((r) => {
                const rx = r.x * s3;
                const ry = r.y * s3;
                const rw = r.w * s3;
                const rh = r.h * s3;
                const wallColor = r.type === "parking" ? "#94a3b8" : r.color || "#e2e8f0";
                const roomWallH = r.type === "parking" ? wallH * 0.45 : wallH;

                return (
                  <div
                    key={r.id}
                    style={{
                      position: "absolute",
                      left: `${rx}px`,
                      top: `${ry}px`,
                      width: `${rw}px`,
                      height: `${rh}px`,
                      transformStyle: "preserve-3d",
                    }}
                  >
                    {/* Floor tile */}
                    <div
                      className="flex flex-col items-center justify-center border border-slate-600/70 text-center"
                      style={{
                        width: "100%",
                        height: "100%",
                        backgroundColor: r.color || "#f1f5f9",
                        transform: "translateZ(1px)",
                      }}
                    >
                      <span className="px-1 text-[8px] font-bold leading-tight text-slate-900">
                        {r.name}
                      </span>
                      <span className="text-[7px] text-slate-700">
                        {r.w}×{r.h}
                      </span>
                    </div>

                    {/* Front wall */}
                    <div
                      style={{
                        position: "absolute",
                        left: 0,
                        bottom: 0,
                        width: `${rw}px`,
                        height: `${roomWallH}px`,
                        backgroundColor: wallColor,
                        filter: "brightness(0.86)",
                        border: "1px solid rgba(15,23,42,0.45)",
                        transformOrigin: "bottom center",
                        transform: "rotateX(-90deg)",
                      }}
                    />

                    {/* Back wall */}
                    <div
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        width: `${rw}px`,
                        height: `${roomWallH}px`,
                        backgroundColor: wallColor,
                        filter: "brightness(0.75)",
                        border: "1px solid rgba(15,23,42,0.45)",
                        transformOrigin: "top center",
                        transform: "rotateX(90deg)",
                      }}
                    />

                    {/* Left wall */}
                    <div
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        width: `${roomWallH}px`,
                        height: `${rh}px`,
                        backgroundColor: wallColor,
                        filter: "brightness(0.8)",
                        border: "1px solid rgba(15,23,42,0.45)",
                        transformOrigin: "left center",
                        transform: "rotateY(-90deg)",
                      }}
                    />

                    {/* Right wall */}
                    <div
                      style={{
                        position: "absolute",
                        right: 0,
                        top: 0,
                        width: `${roomWallH}px`,
                        height: `${rh}px`,
                        backgroundColor: wallColor,
                        filter: "brightness(0.92)",
                        border: "1px solid rgba(15,23,42,0.45)",
                        transformOrigin: "right center",
                        transform: "rotateY(90deg)",
                      }}
                    />
                  </div>
                );
              })}
            </div>

            <span className="absolute bottom-2 left-3 text-[10px] text-slate-400">
              Built-in 3D Cutaway Preview · Floor {activeFloor} of {floors} · DRAFT
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
