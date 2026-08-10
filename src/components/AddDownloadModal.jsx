import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/tauri";
import {
  X, Link, Terminal, AlertCircle, CheckCircle, Loader,
  ChevronDown, Film, Music, Layers,
} from "lucide-react";

export default function AddDownloadModal({ onClose, onAdd }) {
  const [tab, setTab] = useState("url"); // "url" | "curl"

  // URL tab state
  const [url, setUrl] = useState("");
  const [customName, setCustomName] = useState("");
  const [forceHls, setForceHls] = useState(null); // null = auto-detect
  const [urlInfo, setUrlInfo] = useState(null);
  const [urlDetecting, setUrlDetecting] = useState(false);

  // Format picker state
  const [formats, setFormats] = useState(null);       // null = not fetched yet
  const [fetchingFormats, setFetchingFormats] = useState(false);
  const [formatError, setFormatError] = useState("");
  const [selectedVideo, setSelectedVideo] = useState(null); // video-only or combined
  const [selectedAudio, setSelectedAudio] = useState(null); // audio-only
  const [showFormats, setShowFormats] = useState(false);

  // Curl tab state
  const [curlCmd, setCurlCmd] = useState("");
  const [parsedCurl, setParsedCurl] = useState(null);
  const [parseError, setParseError] = useState("");
  const [parsing, setParsing] = useState(false);

  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");

  const urlInputRef = useRef(null);
  const curlInputRef = useRef(null);

  // Auto-focus
  useEffect(() => {
    setTimeout(() => {
      (tab === "url" ? urlInputRef : curlInputRef).current?.focus();
    }, 50);
  }, [tab]);

  // Reset formats when URL changes
  useEffect(() => {
    setFormats(null);
    setSelectedVideo(null);
    setSelectedAudio(null);
    setFormatError("");
    setShowFormats(false);
  }, [url]);

  // Auto-detect URL type
  useEffect(() => {
    if (!url || tab !== "url") { setUrlInfo(null); return; }
    if (!url.startsWith("http://") && !url.startsWith("https://")) return;

    const timer = setTimeout(async () => {
      setUrlDetecting(true);
      try {
        const info = await invoke("detect_url_type", { url });
        setUrlInfo(info);
      } catch {
        setUrlInfo(null);
      } finally {
        setUrlDetecting(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [url, tab]);

  // Auto-parse curl
  useEffect(() => {
    if (!curlCmd.trim() || tab !== "curl") {
      setParsedCurl(null); setParseError(""); return;
    }
    const timer = setTimeout(async () => {
      setParsing(true);
      try {
        const result = await invoke("parse_curl_command", { curlCmd });
        setParsedCurl(result); setParseError("");
      } catch (e) {
        setParsedCurl(null); setParseError(String(e));
      } finally { setParsing(false); }
    }, 500);
    return () => clearTimeout(timer);
  }, [curlCmd, tab]);

  // Close on Escape
  useEffect(() => {
    const handler = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  const handleFormatClick = (fmt) => {
    if (!fmt) {
      setSelectedVideo(null);
      setSelectedAudio(null);
      return;
    }

    // yt-dlp sometimes returns acodec "none" even on audio-only streams.
    // The most reliable indicator is the resolution field which the Rust backend
    // sets to "audio only" whenever vcodec is "none".
    const isAudioOnly = fmt.resolution === "audio only" || fmt.vcodec === "none";

    console.log("[FormatClick]", fmt.formatId, { resolution: fmt.resolution, vcodec: fmt.vcodec, acodec: fmt.acodec, isAudioOnly });

    if (isAudioOnly) {
      // Toggle audio selection independently — video stays untouched
      setSelectedAudio(prev =>
        prev?.formatId === fmt.formatId ? null : fmt
      );
    } else {
      // Video-only or combined — toggle video selection independently
      setSelectedVideo(prev =>
        prev?.formatId === fmt.formatId ? null : fmt
      );
      // If the format already has audio baked in, drop any separate audio pick
      const isVideoOnly = (fmt.acodec || "none") === "none";
      if (!isVideoOnly) {
        setSelectedAudio(null);
      }
    }
  };

  // Fetch available formats from yt-dlp
  const handleFetchFormats = async () => {
    const targetUrl = tab === "url" ? url.trim() : parsedCurl?.url;
    const hdrs = tab === "curl" ? (parsedCurl?.headers ?? {}) : {};
    if (!targetUrl) return;

    setFetchingFormats(true);
    setFormatError("");
    setFormats(null);
    setShowFormats(true);

    try {
      const list = await invoke("fetch_formats", { url: targetUrl, headers: hdrs });
      setFormats(list);
    } catch (e) {
      setFormatError(String(e));
    } finally {
      setFetchingFormats(false);
    }
  };

  const handleSubmit = async () => {
    setError("");
    let finalUrl = "";
    let headers = {};
    let effectiveHls = forceHls;

    if (tab === "url") {
      finalUrl = url.trim();
      if (!finalUrl) { setError("Please enter a URL."); return; }
      if (!finalUrl.startsWith("http://") && !finalUrl.startsWith("https://")) {
        setError("URL must start with http:// or https://"); return;
      }
      if (effectiveHls === null && urlInfo) effectiveHls = urlInfo.isHls;
    } else {
      if (!parsedCurl) {
        setError(parseError || "Invalid cURL command. Make sure it contains a URL."); return;
      }
      finalUrl = parsedCurl.url;
      headers = parsedCurl.headers;
      const info = await invoke("detect_url_type", { url: finalUrl }).catch(() => null);
      if (effectiveHls === null && info) effectiveHls = info.isHls;
    }

    let finalFormatId = null;
    if (selectedVideo && selectedAudio) {
      finalFormatId = `${selectedVideo.formatId}+${selectedAudio.formatId}`;
    } else if (selectedVideo) {
      finalFormatId = selectedVideo.formatId;
    } else if (selectedAudio) {
      finalFormatId = selectedAudio.formatId;
    }

    setAdding(true);
    const success = await onAdd(
      finalUrl, headers, customName.trim() || null, effectiveHls,
      finalFormatId
    );
    setAdding(false);
    if (success) onClose();
  };

  const canFetchFormats =
    (tab === "url" && url.startsWith("http")) ||
    (tab === "curl" && !!parsedCurl);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className="relative z-10 w-full max-w-lg mx-4 bg-surface-800 border border-surface-600 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-surface-700">
          <h2 className="font-semibold text-slate-100 text-base">Add Download</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-surface-700 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-surface-700">
          <TabBtn active={tab === "url"} onClick={() => setTab("url")} icon={<Link size={14} />} label="URL" />
          <TabBtn active={tab === "curl"} onClick={() => setTab("curl")} icon={<Terminal size={14} />} label="cURL Command" />
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {tab === "url" ? (
            <>
              <Field label="Stream / Video URL">
                <input
                  ref={urlInputRef}
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
                  placeholder="https://example.com/stream/master.m3u8"
                  className="input"
                />
              </Field>

              {/* URL type detection badge */}
              {url && (
                <div className="flex items-center gap-2 text-xs">
                  {urlDetecting ? (
                    <span className="text-slate-500 flex items-center gap-1">
                      <Loader size={11} className="animate-spin" /> Detecting…
                    </span>
                  ) : urlInfo ? (
                    <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium ${
                      urlInfo.isHls ? "bg-purple-900/50 text-purple-300" : "bg-blue-900/50 text-blue-300"
                    }`}>
                      <CheckCircle size={11} />
                      {urlInfo.isHls
                        ? "HLS Stream detected → output .mp4"
                        : urlInfo.isDirect
                        ? "Direct media URL → keep original format"
                        : "Website URL → output .mp4"}
                    </span>
                  ) : null}
                </div>
              )}
            </>
          ) : (
            <>
              <Field label="Paste your cURL command">
                <textarea
                  ref={curlInputRef}
                  value={curlCmd}
                  onChange={(e) => setCurlCmd(e.target.value)}
                  placeholder={`curl 'https://example.com/stream/master.m3u8' \\\n  -H 'Authorization: Bearer your-token' \\\n  -H 'Cookie: session=abc123'`}
                  rows={5}
                  className="input font-mono text-xs resize-none"
                />
              </Field>

              {parsing && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader size={11} className="animate-spin" /> Parsing…
                </div>
              )}
              {parsedCurl && !parsing && (
                <div className="rounded-lg bg-surface-700 border border-surface-600 p-3 space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 text-emerald-400 font-medium mb-2">
                    <CheckCircle size={12} /> Parsed successfully
                  </div>
                  <div>
                    <span className="text-slate-500">URL: </span>
                    <span className="text-slate-300 break-all">{parsedCurl.url}</span>
                  </div>
                  {Object.entries(parsedCurl.headers).length > 0 && (
                    <div>
                      <span className="text-slate-500">Headers ({Object.keys(parsedCurl.headers).length}): </span>
                      <span className="text-slate-300">{Object.keys(parsedCurl.headers).join(", ")}</span>
                    </div>
                  )}
                </div>
              )}
              {parseError && !parsing && curlCmd && (
                <div className="flex items-start gap-2 text-xs text-red-400 bg-red-900/20 border border-red-800/30 rounded-lg p-3">
                  <AlertCircle size={12} className="mt-0.5 flex-shrink-0" />
                  {parseError}
                </div>
              )}
            </>
          )}

          {/* ── Format Picker ──────────────────────────────────────────── */}
          <div className="rounded-xl border border-surface-600 bg-surface-700/50 overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2.5">
              <div className="flex items-center gap-2">
                <Layers size={13} className="text-brand-400" />
                <span className="text-xs font-medium text-slate-300">Format</span>
                <div className="flex items-center gap-1">
                  {selectedVideo && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-700/60 text-brand-300 font-medium">
                      {selectedVideo.formatId} · {selectedVideo.resolution} · {selectedVideo.ext.toUpperCase()}
                    </span>
                  )}
                  {selectedAudio && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-900/60 text-emerald-300 font-medium">
                      + {selectedAudio.formatId} (Audio)
                    </span>
                  )}
                  {!selectedVideo && !selectedAudio && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-600 text-slate-400">
                      Auto (best)
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleFetchFormats}
                  disabled={!canFetchFormats || fetchingFormats}
                  className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-brand-700/50 hover:bg-brand-700 text-brand-300 hover:text-brand-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {fetchingFormats
                    ? <><Loader size={11} className="animate-spin" /> Fetching…</>
                    : "Fetch Formats"}
                </button>
                {formats && (
                  <button
                    onClick={() => setShowFormats(p => !p)}
                    className="text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    <ChevronDown size={14} className={`transition-transform ${showFormats ? "rotate-180" : ""}`} />
                  </button>
                )}
              </div>
            </div>

            {/* Format list */}
            {showFormats && (
              <div className="border-t border-surface-600 max-h-56 overflow-y-auto">
                {fetchingFormats && (
                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                    <Loader size={14} className="animate-spin" /> Fetching available formats…
                  </div>
                )}
                {formatError && !fetchingFormats && (
                  <div className="flex items-start gap-2 text-xs text-red-400 p-3">
                    <AlertCircle size={12} className="mt-0.5 flex-shrink-0" />
                    {formatError}
                  </div>
                )}
                {formats && !fetchingFormats && (
                  <>
                    {/* Auto option */}
                    <FormatRow
                      selected={selectedVideo === null && selectedAudio === null}
                      onClick={() => handleFormatClick(null)}
                      label="Auto"
                      sublabel="Let yt-dlp pick the best available quality"
                      badge="AUTO"
                      badgeColor="bg-slate-700 text-slate-300"
                      icon={<Layers size={12} />}
                    />
                    {formats.map((fmt) => {
                      const isVideoOnly = fmt.acodec === "none" && fmt.vcodec !== "none";
                      const isAudioOnly = fmt.vcodec === "none" && fmt.acodec !== "none";
                      const icon = isAudioOnly
                        ? <Music size={12} />
                        : <Film size={12} />;
                      const label = [
                        fmt.resolution !== "unknown" ? fmt.resolution : null,
                        fmt.formatNote || null,
                        fmt.fps ? `${Math.round(fmt.fps)}fps` : null,
                      ].filter(Boolean).join(" · ") || fmt.formatId;

                      const sublabel = [
                        fmt.tbr ? `~${Math.round(fmt.tbr)}kbps` : null,
                        isVideoOnly ? "video only" : isAudioOnly ? "audio only" : null,
                        fmt.filesize ? `~${(fmt.filesize / 1024 / 1024).toFixed(1)}MB` : null,
                      ].filter(Boolean).join(" · ");

                      const badgeColor = isAudioOnly
                        ? "bg-emerald-900/60 text-emerald-300"
                        : isVideoOnly
                        ? "bg-orange-900/60 text-orange-300"
                        : "bg-blue-900/60 text-blue-300";

                      const isPrimarySelected = selectedVideo?.formatId === fmt.formatId;
                      const isSecondarySelected = selectedAudio?.formatId === fmt.formatId;
                      const isSelected = isPrimarySelected || isSecondarySelected;

                      return (
                        <FormatRow
                          key={fmt.formatId}
                          selected={isSelected}
                          isSecondary={isSecondarySelected}
                          onClick={() => handleFormatClick(fmt)}
                          label={label}
                          sublabel={sublabel}
                          badge={fmt.ext.toUpperCase()}
                          badgeColor={badgeColor}
                          icon={icon}
                          formatId={fmt.formatId}
                        />
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Shared fields */}
          <Field label="Custom name (optional)">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
              placeholder="Leave blank to auto-generate"
              className="input"
            />
          </Field>

          {/* HLS override */}
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400">Container override:</span>
            <div className="flex gap-2">
              {[
                { val: null,  label: "Auto" },
                { val: true,  label: "Force HLS" },
                { val: false, label: "Force .mp4" },
              ].map(({ val, label }) => (
                <button
                  key={String(val)}
                  onClick={() => setForceHls(val)}
                  className={`text-xs px-2.5 py-1 rounded-full font-medium transition-colors ${
                    forceHls === val
                      ? "bg-brand-600 text-white"
                      : "bg-surface-700 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Error */}
          {error && (
            <div className="flex items-center gap-2 text-xs text-red-400 bg-red-900/20 border border-red-800/30 rounded-lg p-3">
              <AlertCircle size={12} />
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-5 py-4 border-t border-surface-700 bg-surface-900/50">
          <button onClick={onClose} className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 transition-colors">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={adding || (tab === "curl" && !parsedCurl)}
            className="flex items-center gap-2 px-5 py-2 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors"
          >
            {adding ? <><Loader size={14} className="animate-spin" /> Adding…</> : "Add Download"}
          </button>
        </div>
      </div>

      <style>{`
        .input {
          width: 100%;
          background: #161b22;
          border: 1px solid #252d3a;
          border-radius: 8px;
          padding: 8px 12px;
          color: #e2e8f0;
          font-size: 13px;
          outline: none;
          transition: border-color 0.15s;
        }
        .input:focus { border-color: #0ea5e9; }
        .input::placeholder { color: #4a5568; }
      `}</style>
    </div>
  );
}

function FormatRow({ selected, isSecondary, onClick, label, sublabel, badge, badgeColor, icon, formatId }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-3 py-2 text-left transition-colors ${
        selected ? (isSecondary ? "bg-emerald-900/20 border-l-2 border-emerald-500" : "bg-brand-900/40 border-l-2 border-brand-500") : "hover:bg-surface-600/50 border-l-2 border-transparent"
      }`}
    >
      <span className={`flex-shrink-0 ${selected ? (isSecondary ? "text-emerald-400" : "text-brand-400") : "text-slate-500"}`}>{icon}</span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className={`text-xs font-medium truncate ${selected ? "text-slate-100" : "text-slate-300"}`}>{label}</span>
          {formatId && (
            <span className="text-[10px] text-slate-600 font-mono">{formatId}</span>
          )}
        </div>
        {sublabel && <p className="text-[10px] text-slate-500 mt-0.5">{sublabel}</p>}
      </div>
      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded flex-shrink-0 ${badgeColor}`}>{badge}</span>
      {selected && <CheckCircle size={12} className={`${isSecondary ? "text-emerald-400" : "text-brand-400"} flex-shrink-0`} />}
    </button>
  );
}

function Field({ label, children }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-slate-400">{label}</label>
      {children}
    </div>
  );
}

function TabBtn({ active, onClick, icon, label }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors flex-1 justify-center ${
        active
          ? "text-brand-400 border-b-2 border-brand-500 bg-surface-700/50"
          : "text-slate-400 hover:text-slate-200"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
