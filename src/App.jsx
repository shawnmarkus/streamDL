import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/tauri";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/api/dialog";

import Header from "./components/Header";
import DownloadItem from "./components/DownloadItem";
import AddDownloadModal from "./components/AddDownloadModal";
import SettingsPanel from "./components/SettingsPanel";
import DepsWarning from "./components/DepsWarning";
import EmptyState from "./components/EmptyState";

export default function App() {
  const [downloads, setDownloads] = useState([]);
  const [outputDir, setOutputDir] = useState("");
  const [maxParallel, setMaxParallel] = useState(3);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [deps, setDeps] = useState(null);
  const [expandedLogs, setExpandedLogs] = useState(new Set());
  const [activeTab, setActiveTab] = useState("all"); // all | pending | active | done

  // Keep a ref of downloads for use inside event listener closures
  const downloadsRef = useRef(downloads);
  downloadsRef.current = downloads;

  // ── Bootstrap ──────────────────────────────────────────────────────────────

  useEffect(() => {
    // Load initial state
    Promise.all([
      invoke("get_downloads"),
      invoke("get_output_dir"),
      invoke("check_dependencies"),
    ]).then(([dls, dir, depStatus]) => {
      setDownloads(dls);
      setOutputDir(dir);
      setDeps(depStatus);
    });

    // Listen to real-time progress events from Rust
    const unlisten = listen("download-progress", (event) => {
      const ev = event.payload;
      setDownloads((prev) =>
        prev.map((dl) => {
          if (dl.id !== ev.id) return dl;
          const updated = {
            ...dl,
            status: ev.status,
            progress: ev.progress > dl.progress ? ev.progress : dl.progress,
            speed: ev.speed || dl.speed,
            eta: ev.eta || dl.eta,
            size: ev.size || dl.size,
          };
          if (ev.outputFile) updated.outputFile = ev.outputFile;
          if (ev.error) updated.error = ev.error;
          if (ev.logLine) {
            updated.log = [...(dl.log || []).slice(-199), ev.logLine];
          }
          // Reset progress to 100 on completion
          if (ev.status === "completed") updated.progress = 100;
          return updated;
        })
      );
    });

    return () => { unlisten.then((fn) => fn()); };
  }, []);

  // ── Actions ────────────────────────────────────────────────────────────────

  const handleAddDownload = useCallback(async (url, headers, name, forceHls, formatId) => {
    try {
      const dl = await invoke("add_download", {
        url,
        headers,
        customName: name || null,
        forceHls: forceHls ?? null,
        formatId: formatId ?? null,
      });
      setDownloads((prev) => [...prev, dl]);
      return true;
    } catch (e) {
      alert("Error adding download: " + e);
      return false;
    }
  }, []);

  const handleImportFile = useCallback(async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Text / M3U8", extensions: ["txt", "m3u8", "m3u"] }],
      });
      if (!selected) return;
      const added = await invoke("import_from_file", { filePath: selected });
      setDownloads((prev) => [...prev, ...added]);
    } catch (e) {
      alert("Import error: " + e);
    }
  }, []);

  const handleStartDownload = useCallback(async (id) => {
    try {
      await invoke("start_download", { id });
    } catch (e) {
      console.error("Start error:", e);
      setDownloads((prev) =>
        prev.map((dl) =>
          dl.id === id ? { ...dl, status: "failed", error: String(e) } : dl
        )
      );
    }
  }, []);

  const handleCancelDownload = useCallback(async (id) => {
    try {
      await invoke("cancel_download", { id });
      setDownloads((prev) =>
        prev.map((dl) =>
          dl.id === id ? { ...dl, status: "cancelled" } : dl
        )
      );
    } catch (e) {
      console.error("Cancel error:", e);
    }
  }, []);

  const handleRemoveDownload = useCallback(async (id) => {
    try {
      await invoke("remove_download", { id });
      setDownloads((prev) => prev.filter((dl) => dl.id !== id));
    } catch (e) {
      console.error("Remove error:", e);
    }
  }, []);

  const handleOpenFolder = useCallback(async (id) => {
    try {
      await invoke("open_output_folder", { id });
    } catch (e) {
      console.error("Open folder error:", e);
    }
  }, []);

  const handleClearCompleted = useCallback(async () => {
    try {
      await invoke("clear_completed");
      setDownloads((prev) =>
        prev.filter(
          (dl) => dl.status !== "completed" && dl.status !== "failed"
        )
      );
    } catch (e) {
      console.error(e);
    }
  }, []);

  const handleStartAll = useCallback(async () => {
    const pending = downloads.filter(
      (dl) => dl.status === "pending" || dl.status === "cancelled" || dl.status === "failed"
    );

    // Start in batches respecting maxParallel
    let active = 0;
    const queue = [...pending];

    const startNext = async () => {
      while (active < maxParallel && queue.length > 0) {
        const dl = queue.shift();
        active++;
        handleStartDownload(dl.id).finally(() => {
          active--;
          startNext();
        });
        // Small delay between spawns
        await new Promise((r) => setTimeout(r, 150));
      }
    };

    startNext();
  }, [downloads, maxParallel, handleStartDownload]);

  const handleStopAll = useCallback(async () => {
    const active = downloads.filter(
      (dl) => dl.status === "downloading" || dl.status === "processing"
    );
    for (const dl of active) {
      handleCancelDownload(dl.id);
    }
  }, [downloads, handleCancelDownload]);

  const handleChangeOutputDir = useCallback(async (path) => {
    try {
      await invoke("set_output_dir", { path });
      setOutputDir(path);
    } catch (e) {
      alert("Error setting directory: " + e);
    }
  }, []);

  const toggleLog = useCallback((id) => {
    setExpandedLogs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // ── Derived State ──────────────────────────────────────────────────────────

  const activeCount = downloads.filter(
    (dl) => dl.status === "downloading" || dl.status === "processing"
  ).length;

  const pendingCount = downloads.filter((dl) => dl.status === "pending").length;
  const doneCount = downloads.filter(
    (dl) => dl.status === "completed" || dl.status === "failed" || dl.status === "cancelled"
  ).length;

  const filteredDownloads = downloads.filter((dl) => {
    if (activeTab === "pending") return dl.status === "pending";
    if (activeTab === "active")
      return dl.status === "downloading" || dl.status === "processing";
    if (activeTab === "done")
      return (
        dl.status === "completed" ||
        dl.status === "failed" ||
        dl.status === "cancelled"
      );
    return true;
  });

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-screen bg-surface-900 text-slate-200 overflow-hidden">
      {/* Title bar / Header */}
      <Header
        activeCount={activeCount}
        onAdd={() => setShowAddModal(true)}
        onImport={handleImportFile}
        onSettings={() => setShowSettings((p) => !p)}
        onStartAll={handleStartAll}
        onStopAll={handleStopAll}
        onClearCompleted={handleClearCompleted}
        pendingCount={pendingCount}
        doneCount={doneCount}
        totalCount={downloads.length}
      />

      {/* Dependency warning banner */}
      {deps && (!deps.ytdlp || !deps.ffmpeg) && (
        <DepsWarning deps={deps} />
      )}

      {/* Settings panel (slide-in) */}
      {showSettings && (
        <SettingsPanel
          outputDir={outputDir}
          maxParallel={maxParallel}
          deps={deps}
          onChangeOutputDir={handleChangeOutputDir}
          onChangeMaxParallel={setMaxParallel}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Tab filter */}
      <div className="flex items-center gap-1 px-4 pt-3 pb-0 border-b border-surface-700">
        {[
          { key: "all", label: "All", count: downloads.length },
          { key: "pending", label: "Pending", count: pendingCount },
          { key: "active", label: "Active", count: activeCount },
          { key: "done", label: "Done", count: doneCount },
        ].map(({ key, label, count }) => (
          <button
            key={key}
            onClick={() => setActiveTab(key)}
            className={`px-4 py-2 text-sm font-medium rounded-t transition-colors ${
              activeTab === key
                ? "bg-surface-700 text-brand-400 border-b-2 border-brand-500"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {label}
            {count > 0 && (
              <span className="ml-2 text-xs bg-surface-500 text-slate-300 rounded-full px-2 py-0.5">
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Download list */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
        {filteredDownloads.length === 0 ? (
          <EmptyState
            tab={activeTab}
            onAdd={() => setShowAddModal(true)}
            onImport={handleImportFile}
          />
        ) : (
          filteredDownloads.map((dl) => (
            <DownloadItem
              key={dl.id}
              download={dl}
              logExpanded={expandedLogs.has(dl.id)}
              onStart={() => handleStartDownload(dl.id)}
              onCancel={() => handleCancelDownload(dl.id)}
              onRemove={() => handleRemoveDownload(dl.id)}
              onOpenFolder={() => handleOpenFolder(dl.id)}
              onToggleLog={() => toggleLog(dl.id)}
            />
          ))
        )}
      </div>

      {/* Status bar */}
      <div className="flex items-center justify-between px-4 py-2 bg-surface-800 border-t border-surface-700 text-xs text-slate-500">
        <span>
          {downloads.length} download{downloads.length !== 1 ? "s" : ""}
          {activeCount > 0 && ` · ${activeCount} active`}
        </span>
        <span className="truncate max-w-xs" title={outputDir}>
          📁 {outputDir}
        </span>
      </div>

      {/* Add Download Modal */}
      {showAddModal && (
        <AddDownloadModal
          onClose={() => setShowAddModal(false)}
          onAdd={handleAddDownload}
        />
      )}
    </div>
  );
}
