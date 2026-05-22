import { Download, FolderOpen, Plus } from "lucide-react";

const MESSAGES = {
  all: {
    icon: <Download size={36} className="text-slate-700" />,
    title: "No downloads yet",
    body: "Add a stream URL or paste a cURL command to get started. You can also import a list of URLs from a text file.",
  },
  pending: {
    icon: <Download size={36} className="text-slate-700" />,
    title: "Nothing pending",
    body: "All queued downloads have been started or completed.",
  },
  active: {
    icon: (
      <div className="relative">
        <Download size={36} className="text-slate-700" />
        <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-slate-700" />
      </div>
    ),
    title: "No active downloads",
    body: "Select pending downloads and press Start, or use \"Start All\" to begin.",
  },
  done: {
    icon: <Download size={36} className="text-slate-700" />,
    title: "Nothing here yet",
    body: "Completed, failed, and cancelled downloads will appear here.",
  },
};

export default function EmptyState({ tab, onAdd, onImport }) {
  const msg = MESSAGES[tab] || MESSAGES.all;

  return (
    <div className="flex flex-col items-center justify-center h-full py-20 text-center select-none">
      <div className="mb-4">{msg.icon}</div>
      <h3 className="text-slate-400 font-semibold text-base mb-1">{msg.title}</h3>
      <p className="text-slate-600 text-xs max-w-xs leading-relaxed mb-6">{msg.body}</p>

      {tab === "all" && (
        <div className="flex items-center gap-3">
          <button
            onClick={onAdd}
            className="flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-500 text-white text-sm font-medium rounded-lg transition-colors"
          >
            <Plus size={14} />
            Add URL
          </button>
          <button
            onClick={onImport}
            className="flex items-center gap-2 px-4 py-2 bg-surface-700 hover:bg-surface-600 text-slate-300 hover:text-slate-100 text-sm font-medium rounded-lg transition-colors"
          >
            <FolderOpen size={14} />
            Import File
          </button>
        </div>
      )}
    </div>
  );
}
