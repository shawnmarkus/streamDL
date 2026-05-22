import { useState } from "react";
import {
  Play,
  Square,
  Trash2,
  FolderOpen,
  ChevronDown,
  ChevronUp,
  CheckCircle,
  XCircle,
  AlertCircle,
  Clock,
  Loader,
  RefreshCw,
} from "lucide-react";

const STATUS_CONFIG = {
  pending:     { color: "text-slate-400",  bg: "bg-slate-600",   label: "Pending",     Icon: Clock },
  downloading: { color: "text-brand-400",  bg: "bg-brand-600",   label: "Downloading", Icon: Loader },
  processing:  { color: "text-yellow-400", bg: "bg-yellow-600",  label: "Merging",     Icon: Loader },
  completed:   { color: "text-emerald-400",bg: "bg-emerald-600", label: "Done",        Icon: CheckCircle },
  failed:      { color: "text-red-400",    bg: "bg-red-600",     label: "Failed",      Icon: XCircle },
  cancelled:   { color: "text-orange-400", bg: "bg-orange-600",  label: "Cancelled",   Icon: AlertCircle },
};

export default function DownloadItem({
  download,
  logExpanded,
  onStart,
  onCancel,
  onRemove,
  onOpenFolder,
  onToggleLog,
}) {
  const cfg = STATUS_CONFIG[download.status] || STATUS_CONFIG.pending;
  const { Icon } = cfg;

  const isActive =
    download.status === "downloading" || download.status === "processing";
  const isDone =
    download.status === "completed" ||
    download.status === "failed" ||
    download.status === "cancelled";
  const canStart =
    download.status === "pending" ||
    download.status === "cancelled" ||
    download.status === "failed";

  const progressColor =
    download.status === "completed"
      ? "bg-emerald-500"
      : download.status === "failed"
      ? "bg-red-500"
      : download.status === "processing"
      ? "bg-yellow-500"
      : "bg-brand-500";

  const progressWidth = Math.min(100, Math.max(0, download.progress));

  return (
    <div
      className={`rounded-xl border transition-all ${
        isActive
          ? "border-brand-600/40 bg-surface-800 shadow-lg shadow-brand-900/20"
          : download.status === "completed"
          ? "border-emerald-800/30 bg-surface-800"
          : download.status === "failed"
          ? "border-red-800/30 bg-surface-800"
          : "border-surface-600/50 bg-surface-800"
      }`}
    >
      <div className="p-3">
        {/* Top row: name + type badge + status */}
        <div className="flex items-start gap-3">
          {/* Status icon */}
          <div className={`mt-0.5 flex-shrink-0 ${cfg.color}`}>
            <Icon
              size={16}
              className={isActive ? "animate-spin" : ""}
              style={isActive ? { animationDuration: "1.5s" } : {}}
            />
          </div>

          {/* Main info */}
          <div className="flex-1 min-w-0">
            {/* Name + badges */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-medium text-sm text-slate-100 truncate max-w-xs" title={download.name}>
                {download.name}
              </span>
              <span
                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                  download.isHls
                    ? "bg-purple-800/60 text-purple-300"
                    : "bg-blue-800/60 text-blue-300"
                }`}
              >
                {download.formatId
                  ? `fmt:${download.formatId}`
                  : download.isHls ? "HLS → .mp4" : "→ .mp4"}
              </span>
              <span className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${cfg.bg}/20 ${cfg.color}`}>
                {cfg.label}
              </span>
            </div>

            {/* URL */}
            <p className="text-xs text-slate-500 truncate mt-0.5" title={download.url}>
              {download.url}
            </p>

            {/* Progress bar */}
            <div className="mt-2 flex items-center gap-3">
              <div className="flex-1 h-1.5 bg-surface-600 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${progressColor} ${
                    isActive && progressWidth < 100 ? "progress-shimmer" : ""
                  }`}
                  style={{ width: `${progressWidth}%` }}
                />
              </div>
              <span className="text-xs text-slate-400 w-10 text-right tabular-nums">
                {progressWidth.toFixed(0)}%
              </span>
            </div>

            {/* Stats row */}
            <div className="flex items-center gap-4 mt-1.5 text-xs text-slate-500">
              {download.size && <span>📦 {download.size}</span>}
              {download.speed && isActive && <span>⚡ {download.speed}</span>}
              {download.eta && isActive && <span>⏱ ETA {download.eta}</span>}
              {download.outputFile && download.status === "completed" && (
                <span className="text-emerald-500 truncate max-w-xs" title={download.outputFile}>
                  ✓ {download.outputFile.split(/[/\\]/).pop()}
                </span>
              )}
              {download.error && (
                <span className="text-red-400 truncate max-w-sm" title={download.error}>
                  ✗ {download.error}
                </span>
              )}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1 flex-shrink-0">
            {canStart && (
              <ActionBtn
                icon={<Play size={13} />}
                onClick={onStart}
                title="Start download"
                color="text-emerald-400 hover:text-emerald-300 hover:bg-emerald-900/40"
              />
            )}
            {isActive && (
              <ActionBtn
                icon={<Square size={13} />}
                onClick={onCancel}
                title="Cancel download"
                color="text-red-400 hover:text-red-300 hover:bg-red-900/40"
              />
            )}
            {download.status === "completed" && (
              <ActionBtn
                icon={<FolderOpen size={13} />}
                onClick={onOpenFolder}
                title="Open output folder"
                color="text-brand-400 hover:text-brand-300 hover:bg-brand-900/40"
              />
            )}
            <ActionBtn
              icon={<ChevronDown size={13} className={logExpanded ? "rotate-180" : ""} style={{transition:"transform 0.2s"}} />}
              onClick={onToggleLog}
              title="Toggle log"
              color="text-slate-500 hover:text-slate-300 hover:bg-surface-700"
            />
            {!isActive && (
              <ActionBtn
                icon={<Trash2 size={13} />}
                onClick={onRemove}
                title="Remove"
                color="text-slate-600 hover:text-red-400 hover:bg-red-900/30"
              />
            )}
          </div>
        </div>
      </div>

      {/* Log output */}
      {logExpanded && (
        <div className="border-t border-surface-700 rounded-b-xl overflow-hidden">
          <div className="px-3 py-1 bg-surface-900 flex items-center justify-between">
            <span className="text-[10px] text-slate-500 uppercase font-semibold tracking-wider">
              Output Log
            </span>
            <span className="text-[10px] text-slate-600">{download.log?.length || 0} lines</span>
          </div>
          <div className="log-output bg-surface-900 text-slate-400 max-h-44 overflow-y-auto p-3 space-y-0.5">
            {(download.log || []).length === 0 ? (
              <span className="text-slate-600 italic">No output yet…</span>
            ) : (
              (download.log || []).map((line, i) => (
                <div
                  key={i}
                  className={`leading-5 ${
                    line.startsWith("✓")
                      ? "text-emerald-400"
                      : line.startsWith("✗") || line.startsWith("[err]")
                      ? "text-red-400"
                      : line.includes("[download]")
                      ? "text-slate-400"
                      : line.includes("[Merger]") || line.includes("Merging")
                      ? "text-yellow-400"
                      : "text-slate-500"
                  }`}
                >
                  {line}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ActionBtn({ icon, onClick, title, color }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`p-1.5 rounded-lg transition-colors ${color}`}
    >
      {icon}
    </button>
  );
}
