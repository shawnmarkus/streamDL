# StreamDL

A cross-platform desktop application for downloading HLS streams and videos, built with **Tauri** (Rust backend) + **React** frontend.

---

## Features

- **HLS / M3U8 streams** → output `.ts` (MPEG-TS, always playable)
- **Website videos** (YouTube, Vimeo, etc.) → merged `.mp4`
- **Direct media URLs** → kept in original format
- **Parallel downloads** — configurable 1–8 concurrent
- **cURL import** — paste a full `curl` command with all its headers (auth tokens, cookies, referrers) and it's parsed automatically
- **File import** — drop a `.txt` / `.m3u8` file containing a list of URLs
- **Live progress** — per-download progress bar, speed, ETA, file size
- **Expandable log** — per-download raw yt-dlp output
- **Unique output folders** — each download gets its own isolated directory, no filename clashes
- **Dependency checker** — warns if `yt-dlp` or `ffmpeg` are missing

---

## Requirements

### Runtime (must be installed on your machine)

| Tool       | Purpose         | Install                                       |
| ---------- | --------------- | --------------------------------------------- |
| **yt-dlp** | Download engine | https://github.com/yt-dlp/yt-dlp#installation |
| **ffmpeg** | Merging/muxing  | https://ffmpeg.org/download.html              |

Both must be available in your system `PATH`.

#### Quick install

**macOS (Homebrew):**

```bash
brew install yt-dlp ffmpeg
```

**Linux (Debian/Ubuntu):**

```bash
sudo apt update && sudo apt install ffmpeg
pip install yt-dlp          # or: sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && sudo chmod +x /usr/local/bin/yt-dlp
```

**Windows:**

```powershell
# winget
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg

# or scoop
scoop install yt-dlp ffmpeg
```

### Build Tools

| Tool          | Version | Notes                     |
| ------------- | ------- | ------------------------- |
| **Rust**      | ≥ 1.70  | https://rustup.rs         |
| **Node.js**   | ≥ 18    | https://nodejs.org        |
| **Tauri CLI** | 1.x     | `cargo install tauri-cli` |

**Linux** also needs:

```bash
sudo apt install libwebkit2gtk-4.0-dev build-essential curl wget libssl-dev \
  libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
```

---

## Development

```bash
# 1. Clone
git clone https://github.com/your-username/stream-dl.git
cd stream-dl

# 2. Install JS dependencies
npm install

# 3. Run in development mode (hot-reload)
npm run tauri dev
```

---

## Building a Release

```bash
cargo tauri build
```

Output installers are placed in `src-tauri/target/release/bundle/`:

- **macOS** → `.dmg` + `.app`
- **Windows** → `.msi` + `.exe` (NSIS)
- **Linux** → `.deb` + `.AppImage`

---

## How It Works

### HLS Streams (M3U8)

1. yt-dlp fetches the master playlist and resolves the best quality variant
2. All `.ts` chunks are downloaded in order
3. yt-dlp passes `--hls-use-mpegts` so the final output stays as a `.ts` container
4. **No re-muxing to MP4** → preserves playability for streams that would otherwise produce unplayable MP4 files

### Non-HLS / Website Videos

1. yt-dlp selects the best video+audio formats
2. ffmpeg merges them into `.mp4`

### Direct URLs

- Downloaded directly without format conversion

### Parallel Downloads

"Start All" drains the pending queue in batches of `maxParallel` (default 3). Each download spawns its own `yt-dlp` subprocess and its output is streamed back to the UI in real-time via Tauri events.

### Unique Naming

Each download is assigned a UUID at creation time. The working directory is `<OutputDir>/<uuid>/`. The final output file is named `<sanitizedName>_<shortId>.<ext>`.

### cURL Import

The Rust `parse_curl_command` function tokenizes the shell string (handling single quotes, double quotes, backslash continuations, and multi-line commands) and extracts:

- The URL
- All `-H` / `--header` headers
- `-A` / `--user-agent`
- `-b` / `--cookie`
- `-e` / `--referer`

These headers are forwarded to yt-dlp via `--add-header` flags.

---

## Project Structure

```
stream-dl/
├── src/                        # React frontend
│   ├── App.jsx                 # Root component + state
│   ├── index.css               # Tailwind + globals
│   └── components/
│       ├── Header.jsx          # Title bar + action buttons
│       ├── DownloadItem.jsx    # Per-download card
│       ├── AddDownloadModal.jsx# Add URL / cURL dialog
│       ├── SettingsPanel.jsx   # Settings slide-out
│       ├── DepsWarning.jsx     # Missing-dependency banner
│       └── EmptyState.jsx      # Empty list placeholder
├── src-tauri/
│   ├── src/main.rs             # All Rust logic
│   ├── Cargo.toml
│   ├── build.rs
│   └── tauri.conf.json
├── index.html
├── vite.config.js
├── tailwind.config.js
└── package.json
```

---

## Troubleshooting

| Problem               | Fix                                                                         |
| --------------------- | --------------------------------------------------------------------------- |
| "yt-dlp not found"    | Install yt-dlp and ensure it's in PATH. Restart the app after.              |
| Progress stuck at 0%  | Check the log panel for yt-dlp error output                                 |
| HLS output won't play | Make sure output is `.ts`, not `.mp4`. Use "Force .ts" override if needed.  |
| Headers not working   | Use the cURL tab — paste the full `curl` command from your browser DevTools |
| Build fails on Linux  | Install the webkit2gtk dev packages listed above                            |

---

## License

MIT
