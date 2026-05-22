import { useState } from "react";
import { invoke } from "@tauri-apps/api/tauri";
import { open } from "@tauri-apps/api/dialog";
import { open as shellOpen } from "@tauri-apps/api/shell";
import {
  X,
  FolderOpen,
  CheckCircle,
  XCircle,
  RefreshCw,
  Layers,
} from "lucide-react";

export default function SettingsPanel({
  outputDir,
  maxParallel,
  deps,
  onChangeOutputDir,
  onChangeMaxParallel,
  onClose,
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [localDeps, setLocalDeps] = useState(deps);

  const pickFolder = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (selected) onChangeOutputDir(selected);
    } catch (e) {
      alert("Could not open folder picker: " + e);
    }
  };

  const recheckDeps = async () => {
    setRefreshing(true);
    try {
      const d = await invoke("check_dependencies");
      setLocalDeps(d);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="border-b border-surface-700 bg-surface-800 px-6 py-5 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-100 text-sm">Settings</h3>
        <button
          onClick={onClose}
          className="p-1 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-surface-700 transition-colors"
        >
          <X size={15} />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        {/* Output directory */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-400 uppercase tracking-wider">
            Output Directory
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={outputDir}
              readOnly
              className="flex-1 bg-surface-700 border border-surface-600 rounded-lg px-3 py-2 text-xs text-slate-300 outline-none cursor-default truncate"
              title={outputDir}
            />
            <button
              onClick={pickFolder}
              className="flex items-center gap-1.5 px-3 py-2 bg-surface-700 hover:bg-surface-600 border border-surface-600 rounded-lg text-xs text-slate-300 hover:text-slate-100 transition-colors"
            >
              <FolderOpen size={13} />
              Browse
            </button>
          </div>
          <p className="text-[11px] text-slate-600">
            Each download gets its own sub-folder with a unique ID.
          </p>
        </div>

        {/* Parallel downloads */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-400 uppercase tracking-wider">
            Parallel Downloads
          </label>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={1}
              max={8}
              value={maxParallel}
              onChange={(e) => onChangeMaxParallel(Number(e.target.value))}
              className="flex-1 accent-brand-500"
            />
            <span className="w-8 text-center text-sm font-bold text-brand-400">
              {maxParallel}
            </span>
          </div>
          <div className="flex justify-between text-[11px] text-slate-600">
            <span>1 (sequential)</span>
            <span>8 (max)</span>
          </div>
          <p className="text-[11px] text-slate-600">
            How many streams download simultaneously when using "Start All".
          </p>
        </div>
      </div>

      {/* Dependency status */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="block text-xs font-medium text-slate-400 uppercase tracking-wider">
            Dependencies
          </label>
          <button
            onClick={recheckDeps}
            disabled={refreshing}
            className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={11} className={refreshing ? "animate-spin" : ""} />
            Re-check
          </button>
        </div>
        <div className="flex gap-4 flex-wrap">
          <DepBadge
            name="yt-dlp"
            ok={localDeps?.ytdlp}
            version={localDeps?.ytdlpVersion}
            installUrl="https://github.com/yt-dlp/yt-dlp#installation"
          />
          <DepBadge
            name="ffmpeg"
            ok={localDeps?.ffmpeg}
            version={localDeps?.ffmpegVersion}
            installUrl="https://ffmpeg.org/download.html"
          />
        </div>
        {(!localDeps?.ytdlp || !localDeps?.ffmpeg) && (
          <p className="text-[11px] text-amber-500/80 bg-amber-900/20 border border-amber-800/30 rounded-lg px-3 py-2">
            Missing dependencies must be installed and available in your system PATH before downloads will work.
          </p>
        )}
      </div>

      {/* HLS info */}
      <div className="rounded-lg bg-surface-700/50 border border-surface-600/50 px-4 py-3 space-y-1">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
          <Layers size={13} />
          Format Behaviour
        </div>
        <ul className="space-y-1 text-[11px] text-slate-500 list-disc list-inside ml-1">
          <li>HLS / M3U8 streams → saved as <code className="text-purple-400">.ts</code> (MPEG-TS container, always playable)</li>
          <li>Website videos (YouTube, Vimeo, etc.) → merged as <code className="text-blue-400">.mp4</code></li>
          <li>Direct media URLs → kept in their original format</li>
          <li>You can override per-download using the format buttons in the Add dialog</li>
        </ul>
      </div>
    </div>
  );
}

function DepBadge({ name, ok, version, installUrl }) {
  return (
    <div
      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium ${
        ok
          ? "bg-emerald-900/20 border-emerald-800/40 text-emerald-400"
          : "bg-red-900/20 border-red-800/40 text-red-400"
      }`}
    >
      {ok ? <CheckCircle size={12} /> : <XCircle size={12} />}
      <span>{name}</span>
      {ok && version && (
        <span className="text-[10px] opacity-60 font-normal">{version}</span>
      )}
      {!ok && (
        <a
          href={installUrl}
          target="_blank"
          rel="noreferrer"
          className="underline opacity-70 hover:opacity-100 font-normal"
          onClick={(e) => {
            e.preventDefault();
            shellOpen(installUrl).catch(() => {
              window.open(installUrl, "_blank");
            });
          }}
        >
          Install
        </a>
      )}
    </div>
  );
}
