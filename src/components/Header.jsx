import {
  Download,
  Plus,
  FolderOpen,
  Play,
  Square,
  Trash2,
  Settings,
  Zap,
} from "lucide-react";

export default function Header({
  activeCount,
  pendingCount,
  doneCount,
  totalCount,
  onAdd,
  onImport,
  onSettings,
  onStartAll,
  onStopAll,
  onClearCompleted,
}) {
  return (
    <div
      className="flex items-center gap-3 px-4 py-3 bg-surface-800 border-b border-surface-700 select-none"
      data-tauri-drag-region
    >
      {/* Logo + title */}
      <div className="flex items-center gap-2 mr-2" data-tauri-drag-region>
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 flex items-center justify-center shadow-lg">
          <Download size={14} className="text-white" />
        </div>
        <span className="font-bold text-slate-100 text-base tracking-tight">
          Stream<span className="text-brand-400">DL</span>
        </span>
        {activeCount > 0 && (
          <span className="ml-1 text-xs bg-brand-600 text-white rounded-full px-2 py-0.5 font-medium animate-pulse">
            {activeCount} active
          </span>
        )}
      </div>

      {/* Spacer */}
      <div className="flex-1" data-tauri-drag-region />

      {/* Action buttons */}
      <div className="flex items-center gap-2">
        {/* Start all */}
        <Btn
          icon={<Play size={14} />}
          label="Start All"
          onClick={onStartAll}
          disabled={pendingCount === 0}
          variant="primary"
          title={`Start all ${pendingCount} pending downloads`}
        />

        {/* Stop all */}
        <Btn
          icon={<Square size={14} />}
          label="Stop All"
          onClick={onStopAll}
          disabled={activeCount === 0}
          title="Stop all active downloads"
        />

        {/* Import file */}
        <Btn
          icon={<FolderOpen size={14} />}
          label="Import File"
          onClick={onImport}
          title="Import URLs from a .txt or .m3u8 file"
        />

        {/* Clear done */}
        {doneCount > 0 && (
          <Btn
            icon={<Trash2 size={14} />}
            label="Clear Done"
            onClick={onClearCompleted}
            title="Remove completed/failed/cancelled downloads"
          />
        )}

        {/* Separator */}
        <div className="w-px h-5 bg-surface-600" />

        {/* Add */}
        <button
          onClick={onAdd}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-sm font-medium transition-colors shadow"
          title="Add a new download"
        >
          <Plus size={14} />
          Add
        </button>

        {/* Settings */}
        <button
          onClick={onSettings}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-surface-700 transition-colors"
          title="Settings"
        >
          <Settings size={16} />
        </button>
      </div>
    </div>
  );
}

function Btn({ icon, label, onClick, disabled, variant, title }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors
        ${
          disabled
            ? "opacity-40 cursor-not-allowed text-slate-500 bg-surface-700"
            : variant === "primary"
            ? "bg-emerald-700 hover:bg-emerald-600 text-white"
            : "bg-surface-700 hover:bg-surface-600 text-slate-300 hover:text-slate-100"
        }`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
