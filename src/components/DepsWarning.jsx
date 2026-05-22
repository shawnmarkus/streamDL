import { AlertTriangle } from "lucide-react";

export default function DepsWarning({ deps }) {
  const missing = [];
  if (!deps?.ytdlp)  missing.push("yt-dlp");
  if (!deps?.ffmpeg) missing.push("ffmpeg");

  const installGuide = {
    "yt-dlp":  "https://github.com/yt-dlp/yt-dlp#installation",
    "ffmpeg":  "https://ffmpeg.org/download.html",
  };

  return (
    <div className="flex items-start gap-3 px-4 py-3 bg-amber-900/30 border-b border-amber-800/40 text-amber-300">
      <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" />
      <div className="text-xs leading-relaxed">
        <span className="font-semibold">Missing: {missing.join(", ")}</span>
        {" — "}
        Downloads won't work until these are installed and in your system PATH.{" "}
        {missing.map((dep, i) => (
          <span key={dep}>
            {i > 0 && " · "}
            <a
              href={installGuide[dep]}
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-amber-100 transition-colors"
            >
              Install {dep}
            </a>
          </span>
        ))}
      </div>
    </div>
  );
}
