#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use uuid::Uuid;

// ─── Data Types ──────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum DownloadStatus {
    Pending,
    Downloading,
    Processing,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Download {
    pub id: String,
    pub url: String,
    pub headers: HashMap<String, String>,
    pub status: DownloadStatus,
    pub progress: f64,
    pub speed: String,
    pub eta: String,
    pub size: String,
    pub output_file: Option<String>,
    pub error: Option<String>,
    pub is_hls: bool,
    pub name: String,
    pub log: Vec<String>,
    /// yt-dlp format id chosen by the user (e.g. "137+140", "bestvideo+bestaudio")
    pub format_id: Option<String>,
}

/// One entry from yt-dlp's format list
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatInfo {
    pub format_id: String,
    pub ext: String,
    pub resolution: String,  // e.g. "1920x1080" or "audio only"
    pub fps: Option<f64>,
    pub tbr: Option<f64>,    // total bitrate kbps
    pub vcodec: String,
    pub acodec: String,
    pub filesize: Option<u64>,
    pub format_note: String, // e.g. "1080p", "DASH video"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub id: String,
    pub status: DownloadStatus,
    pub progress: f64,
    pub speed: String,
    pub eta: String,
    pub size: String,
    pub error: Option<String>,
    pub output_file: Option<String>,
    pub log_line: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedCurl {
    pub url: String,
    pub headers: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DependencyStatus {
    pub ytdlp: bool,
    pub ffmpeg: bool,
    pub ytdlp_version: Option<String>,
    pub ffmpeg_version: Option<String>,
}

// ─── App State ────────────────────────────────────────────────────────────────

pub struct AppState {
    pub downloads: Arc<Mutex<Vec<Download>>>,
    pub output_dir: Arc<Mutex<PathBuf>>,
    /// Maps download id → child process PID for cancellation
    pub pids: Arc<Mutex<HashMap<String, u32>>>,
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

fn state_file_path() -> PathBuf {
    let mut path = dirs::config_dir().unwrap_or_else(|| dirs::home_dir().unwrap_or_else(|| PathBuf::from(".")));
    path.push("stream-dl");
    std::fs::create_dir_all(&path).ok();
    path.push("state.json");
    path
}

fn save_state(state: &AppState) {
    let dls = state.downloads.lock().unwrap().clone();
    let out = state.output_dir.lock().unwrap().clone();
    let p_state = serde_json::json!({
        "downloads": dls,
        "output_dir": out,
    });
    if let Ok(json) = serde_json::to_string_pretty(&p_state) {
        let _ = std::fs::write(state_file_path(), json);
    }
}

fn ytdlp_bin() -> &'static str {
    if cfg!(target_os = "windows") {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    }
}

fn is_hls_url(url: &str) -> bool {
    let u = url.to_lowercase();
    u.contains(".m3u8")
        || u.contains("m3u8")
        || u.contains("/hls/")
        || u.contains("playlist.m3u")
}

fn is_direct_media_url(url: &str) -> bool {
    let u = url.to_lowercase().split('?').next().unwrap_or("").to_string();
    [".mp4", ".mkv", ".webm", ".avi", ".mov", ".flv", ".ts", ".wmv"]
        .iter()
        .any(|e| u.ends_with(e))
}

fn sanitize_name(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>()
        .trim_matches('_')
        .to_string()
}

fn generate_unique_name(url: &str) -> String {
    let short_id = &Uuid::new_v4().to_string().replace('-', "")[..8];
    let url_path = url.split('?').next().unwrap_or(url);
    let filename = url_path.split('/').last().unwrap_or("video");
    let stem = filename.split('.').next().unwrap_or("video");
    let safe = sanitize_name(stem);
    let base = if safe.len() < 2 { "video".to_string() } else { safe };
    format!("{}_{}", base, short_id)
}

/// Parse yt-dlp progress line:
/// "[download]  45.6% of 100.00MiB at  2.50MiB/s ETA 00:22"
fn parse_ytdlp_progress(line: &str) -> Option<(f64, String, String, String)> {
    if !line.starts_with("[download]") {
        return None;
    }
    // Look for percentage
    let pct_idx = line.find('%')?;
    let before_pct = &line[..pct_idx];
    let pct_start = before_pct.rfind(|c: char| c == ' ' || c == '\t')
        .map(|i| i + 1)
        .unwrap_or(0);
    let pct_str = &before_pct[pct_start..];
    let progress: f64 = pct_str.trim().parse().ok()?;

    let rest = &line[pct_idx + 1..];

    // Size: "of X.XXMiB"
    let size = rest
        .split("of")
        .nth(1)
        .and_then(|s| s.split_whitespace().next())
        .unwrap_or("")
        .to_string();

    // Speed: "at X.XXMiB/s"
    let speed = rest
        .split("at")
        .nth(1)
        .and_then(|s| s.split_whitespace().next())
        .unwrap_or("")
        .to_string();

    // ETA: "ETA HH:MM:SS"
    let eta = rest
        .split("ETA")
        .nth(1)
        .and_then(|s| s.split_whitespace().next())
        .unwrap_or("")
        .to_string();

    Some((progress, speed, eta, size))
}

fn emit_progress(app: &AppHandle, event: ProgressEvent) {
    let _ = app.emit_all("download-progress", &event);
}

fn update_download_state(
    downloads: &Arc<Mutex<Vec<Download>>>,
    id: &str,
    f: impl FnOnce(&mut Download),
) {
    if let Ok(mut dl) = downloads.lock() {
        if let Some(d) = dl.iter_mut().find(|d| d.id == id) {
            f(d);
        }
    }
}

// ─── Tauri Commands ───────────────────────────────────────────────────────────

#[tauri::command]
async fn check_dependencies() -> DependencyStatus {
    let ytdlp_output = tokio::process::Command::new(ytdlp_bin())
        .arg("--version")
        .output()
        .await;

    let (ytdlp, ytdlp_version) = match ytdlp_output {
        Ok(out) if out.status.success() => {
            let ver = String::from_utf8_lossy(&out.stdout).trim().to_string();
            (true, Some(ver))
        }
        _ => (false, None),
    };

    let ffmpeg_output = tokio::process::Command::new("ffmpeg")
        .arg("-version")
        .output()
        .await;

    let (ffmpeg, ffmpeg_version) = match ffmpeg_output {
        Ok(out) if out.status.success() => {
            let full = String::from_utf8_lossy(&out.stdout);
            let ver = full
                .lines()
                .next()
                .unwrap_or("")
                .split_whitespace()
                .nth(2)
                .unwrap_or("")
                .to_string();
            (true, Some(ver))
        }
        _ => (false, None),
    };

    DependencyStatus {
        ytdlp,
        ffmpeg,
        ytdlp_version,
        ffmpeg_version,
    }
}

#[tauri::command]
fn parse_curl_command(curl_cmd: String) -> Result<ParsedCurl, String> {
    let tokens = tokenize_shell(&curl_cmd);
    let mut url = String::new();
    let mut headers: HashMap<String, String> = HashMap::new();

    let mut i = 0;
    while i < tokens.len() {
        match tokens[i].as_str() {
            "curl" | "--silent" | "-s" | "-L" | "--location" | "--compressed"
            | "--insecure" | "-k" | "-v" | "--verbose" => {}

            "-H" | "--header" => {
                if i + 1 < tokens.len() {
                    i += 1;
                    let h = &tokens[i];
                    if let Some(pos) = h.find(':') {
                        let k = h[..pos].trim().to_string();
                        let v = h[pos + 1..].trim().to_string();
                        headers.insert(k, v);
                    }
                }
            }

            "-A" | "--user-agent" => {
                if i + 1 < tokens.len() {
                    i += 1;
                    headers.insert("User-Agent".into(), tokens[i].clone());
                }
            }

            "-b" | "--cookie" => {
                if i + 1 < tokens.len() {
                    i += 1;
                    headers.insert("Cookie".into(), tokens[i].clone());
                }
            }

            "-e" | "--referer" => {
                if i + 1 < tokens.len() {
                    i += 1;
                    headers.insert("Referer".into(), tokens[i].clone());
                }
            }

            // Flags that consume the next token but we don't use
            "-o" | "--output" | "-u" | "--user" | "--connect-timeout"
            | "--max-time" | "-m" | "--proxy" | "-x" => {
                i += 1;
            }

            t if t.starts_with("http://") || t.starts_with("https://") => {
                url = t.to_string();
            }

            _ => {}
        }
        i += 1;
    }

    if url.is_empty() {
        Err("No URL found in the cURL command. Make sure it starts with http:// or https://".into())
    } else {
        Ok(ParsedCurl { url, headers })
    }
}

/// Shell-style tokenizer: handles single-quotes, double-quotes, and backslash continuations.
fn tokenize_shell(cmd: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut cur = String::new();
    let mut in_sq = false;
    let mut in_dq = false;
    let mut chars = cmd.chars().peekable();

    while let Some(c) = chars.next() {
        match c {
            '\'' if !in_dq => in_sq = !in_sq,
            '"' if !in_sq => in_dq = !in_dq,
            '\\' if !in_sq => {
                // backslash-newline = line continuation → skip
                if chars.peek() == Some(&'\n') {
                    chars.next();
                } else if let Some(nc) = chars.next() {
                    cur.push(nc);
                }
            }
            ' ' | '\t' | '\n' | '\r' if !in_sq && !in_dq => {
                if !cur.is_empty() {
                    tokens.push(cur.clone());
                    cur.clear();
                }
            }
            _ => cur.push(c),
        }
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    tokens
}

#[tauri::command]
async fn fetch_formats(
    url: String,
    headers: HashMap<String, String>,
) -> Result<Vec<FormatInfo>, String> {
    let mut cmd = tokio::process::Command::new(ytdlp_bin());
    cmd.arg("--dump-json")
       .arg("--no-download")
       .arg("--no-warnings");

    for (k, v) in &headers {
        cmd.arg("--add-header").arg(format!("{}:{}", k, v));
    }
    cmd.arg(&url)
       .stdout(Stdio::piped())
       .stderr(Stdio::piped());

    let output = cmd.output().await
        .map_err(|e| format!("Failed to run yt-dlp: {}", e))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("yt-dlp error: {}", err.trim()));
    }

    let json_str = String::from_utf8_lossy(&output.stdout);
    let json: serde_json::Value = serde_json::from_str(&json_str)
        .map_err(|e| format!("JSON parse error: {}", e))?;

    let formats = json["formats"].as_array()
        .ok_or_else(|| "No formats found in yt-dlp output".to_string())?;

    let result: Vec<FormatInfo> = formats.iter().filter_map(|f| {
        let format_id = f["format_id"].as_str()?.to_string();
        let ext = f["ext"].as_str().unwrap_or("?").to_string();
        let vcodec = f["vcodec"].as_str().unwrap_or("none").to_string();
        let acodec = f["acodec"].as_str().unwrap_or("none").to_string();

        // Build human-readable resolution
        let resolution = if let (Some(w), Some(h)) = (f["width"].as_u64(), f["height"].as_u64()) {
            format!("{}x{}", w, h)
        } else if vcodec == "none" {
            "audio only".to_string()
        } else {
            "unknown".to_string()
        };

        let format_note = f["format_note"].as_str().unwrap_or("").to_string();
        let fps = f["fps"].as_f64();
        let tbr = f["tbr"].as_f64();
        let filesize = f["filesize"].as_u64()
            .or_else(|| f["filesize_approx"].as_u64());

        Some(FormatInfo { format_id, ext, resolution, fps, tbr, vcodec, acodec, filesize, format_note })
    }).collect();

    Ok(result)
}

#[tauri::command]
fn add_download(
    url: String,
    headers: HashMap<String, String>,
    custom_name: Option<String>,
    force_hls: Option<bool>,
    format_id: Option<String>,
    state: State<AppState>,
) -> Result<Download, String> {
    let id = Uuid::new_v4().to_string();
    let is_hls = force_hls.unwrap_or_else(|| is_hls_url(&url));
    let name = custom_name
        .map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| generate_unique_name(&url));

    let dl = Download {
        id: id.clone(),
        url,
        headers,
        status: DownloadStatus::Pending,
        progress: 0.0,
        speed: String::new(),
        eta: String::new(),
        size: String::new(),
        output_file: None,
        error: None,
        is_hls,
        name,
        log: Vec::new(),
        format_id,
    };

    state.downloads.lock().unwrap().push(dl.clone());
    save_state(&state);
    Ok(dl)
}

#[tauri::command]
fn get_downloads(state: State<AppState>) -> Vec<Download> {
    state.downloads.lock().unwrap().clone()
}

#[tauri::command]
fn remove_download(id: String, state: State<AppState>) -> Result<(), String> {
    state.downloads.lock().unwrap().retain(|d| d.id != id);
    save_state(&state);
    Ok(())
}

#[tauri::command]
fn clear_completed(state: State<AppState>) -> Result<(), String> {
    state.downloads.lock().unwrap().retain(|d| {
        d.status != DownloadStatus::Completed && d.status != DownloadStatus::Failed
    });
    save_state(&state);
    Ok(())
}

#[tauri::command]
fn import_from_file(file_path: String, state: State<AppState>) -> Result<Vec<Download>, String> {
    let content =
        std::fs::read_to_string(&file_path).map_err(|e| format!("Failed to read file: {}", e))?;

    let mut added = Vec::new();
    let mut downloads = state.downloads.lock().unwrap();

    for line in content.lines() {
        let raw = line.trim();
        if raw.is_empty() || raw.starts_with('#') {
            continue;
        }
        // Accept plain URLs
        if raw.starts_with("http://") || raw.starts_with("https://") {
            let id = Uuid::new_v4().to_string();
            let is_hls = is_hls_url(raw);
            let name = generate_unique_name(raw);

            let dl = Download {
                id,
                url: raw.to_string(),
                headers: HashMap::new(),
                status: DownloadStatus::Pending,
                progress: 0.0,
                speed: String::new(),
                eta: String::new(),
                size: String::new(),
                output_file: None,
                error: None,
                is_hls,
                name,
                log: Vec::new(),
                format_id: None,
            };
            added.push(dl.clone());
            downloads.push(dl);
        }
    }

    save_state(&state);
    Ok(added)
}

#[tauri::command]
fn set_output_dir(path: String, state: State<AppState>) -> Result<(), String> {
    let p = PathBuf::from(&path);
    std::fs::create_dir_all(&p).map_err(|e| format!("Cannot create directory: {}", e))?;
    *state.output_dir.lock().unwrap() = p;
    save_state(&state);
    Ok(())
}

#[tauri::command]
fn get_output_dir(state: State<AppState>) -> String {
    state
        .output_dir
        .lock()
        .unwrap()
        .to_string_lossy()
        .to_string()
}

#[tauri::command]
fn open_output_folder(id: String, state: State<AppState>) -> Result<(), String> {
    let output_dir = state.output_dir.lock().unwrap().clone();
    let dl_dir = output_dir.join(&id);
    let path = if dl_dir.exists() {
        dl_dir
    } else {
        output_dir
    };

    #[cfg(target_os = "windows")]
    std::process::Command::new("explorer")
        .arg(path.to_str().unwrap_or("."))
        .spawn()
        .ok();

    #[cfg(target_os = "macos")]
    std::process::Command::new("open")
        .arg(path.to_str().unwrap_or("."))
        .spawn()
        .ok();

    #[cfg(target_os = "linux")]
    std::process::Command::new("xdg-open")
        .arg(path.to_str().unwrap_or("."))
        .spawn()
        .ok();

    Ok(())
}

#[tauri::command]
fn detect_url_type(url: String) -> serde_json::Value {
    serde_json::json!({
        "isHls": is_hls_url(&url),
        "isDirect": is_direct_media_url(&url),
        "suggestedExt": if is_hls_url(&url) { "ts" } else { "mp4" },
    })
}

/// Start a single download. Spawns a background task and returns immediately.
#[tauri::command]
async fn start_download(
    id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // Clone everything we need before spawning
    let download = {
        let dls = state.downloads.lock().unwrap();
        dls.iter().find(|d| d.id == id).cloned()
    }
    .ok_or_else(|| format!("Download {} not found", id))?;

    // Only start pending/failed downloads
    match download.status {
        DownloadStatus::Downloading | DownloadStatus::Processing => {
            return Err("Already downloading".into());
        }
        _ => {}
    }

    let downloads = state.downloads.clone();
    let output_dir = state.output_dir.lock().unwrap().clone();
    let pids = state.pids.clone();

    // Mark as downloading
    update_download_state(&downloads, &id, |d| {
        d.status = DownloadStatus::Downloading;
        d.progress = 0.0;
        d.error = None;
        d.log.clear();
    });

    save_state(&state);

    emit_progress(
        &app,
        ProgressEvent {
            id: id.clone(),
            status: DownloadStatus::Downloading,
            progress: 0.0,
            speed: String::new(),
            eta: String::new(),
            size: String::new(),
            error: None,
            output_file: None,
            log_line: Some("Starting download…".into()),
        },
    );

    tokio::spawn(async move {
        run_download(download, output_dir, downloads, pids, app).await;
    });

    Ok(())
}

#[tauri::command]
async fn cancel_download(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let pid = state.pids.lock().unwrap().remove(&id);

    if let Some(pid) = pid {
        kill_pid(pid);
    }

    update_download_state(&state.downloads, &id, |d| {
        d.status = DownloadStatus::Cancelled;
    });

    save_state(&state);

    Ok(())
}

// ─── Core Download Logic ──────────────────────────────────────────────────────

async fn run_download(
    dl: Download,
    output_dir: PathBuf,
    downloads: Arc<Mutex<Vec<Download>>>,
    pids: Arc<Mutex<HashMap<String, u32>>>,
    app: AppHandle,
) {
    let id = dl.id.clone();

    // Create per-download directory
    let dl_dir = output_dir.join(&id);
    if let Err(e) = std::fs::create_dir_all(&dl_dir) {
        finish_with_error(&downloads, &pids, &app, &id, &format!("Cannot create dir: {}", e));
        return;
    }

    // Determine output extension & template
    // HLS streams get mp4 container; direct files keep their native ext
    let ext = if dl.is_hls {
        "mp4"
    } else {
        "%(ext)s"
    };

    let out_template = dl_dir.join(format!("{}.{}", dl.name, ext));
    let out_template_str = out_template.to_string_lossy().to_string();

    // Build yt-dlp command
    let mut cmd = Command::new(ytdlp_bin());

    // Apply user-chosen format if provided, otherwise let yt-dlp auto-select
    if let Some(ref fid) = dl.format_id {
        cmd.arg("--format").arg(fid);
    }

    if dl.is_hls {
        cmd.arg("--hls-use-mpegts")
           .arg("--merge-output-format").arg("mp4");
    } else {
        if !is_direct_media_url(&dl.url) {
            cmd.arg("--merge-output-format").arg("mp4");
        }
    }

    // Custom headers
    for (k, v) in &dl.headers {
        cmd.arg("--add-header").arg(format!("{}:{}", k, v));
    }

    cmd.arg("--newline")      // One line per progress update
        .arg("--no-part")     // No .part temp files
        .arg("--no-mtime")    // Don't set modification time
        .arg("-o")
        .arg(&out_template_str)
        .arg(&dl.url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            let msg = if e.kind() == std::io::ErrorKind::NotFound {
                "yt-dlp not found. Please install it and ensure it's in your PATH.".to_string()
            } else {
                format!("Failed to launch yt-dlp: {}", e)
            };
            finish_with_error(&downloads, &pids, &app, &id, &msg);
            return;
        }
    };

    // Store PID for cancellation
    if let Some(pid) = child.id() {
        pids.lock().unwrap().insert(id.clone(), pid);
    }

    // Spawn stdout reader
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let app_out = app.clone();
    let downloads_out = downloads.clone();
    let id_out = id.clone();

    let stdout_handle = tokio::spawn(async move {
        let Some(stdout) = stdout else { return };
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let line_clone = line.clone();
            let parsed = parse_ytdlp_progress(&line);

            update_download_state(&downloads_out, &id_out, |d| {
                if let Some((pct, spd, eta, sz)) = &parsed {
                    d.progress = *pct;
                    d.speed = spd.clone();
                    d.eta = eta.clone();
                    if !sz.is_empty() {
                        d.size = sz.clone();
                    }
                }
                // Check if yt-dlp is merging
                if line.contains("[Merger]") || line.contains("Merging formats") {
                    d.status = DownloadStatus::Processing;
                }
                d.log.push(line_clone.clone());
                if d.log.len() > 200 {
                    d.log.remove(0);
                }
            });

            let (progress, speed, eta, size, status) = {
                let dls = downloads_out.lock().unwrap();
                if let Some(d) = dls.iter().find(|d| d.id == id_out) {
                    (d.progress, d.speed.clone(), d.eta.clone(), d.size.clone(), d.status.clone())
                } else {
                    (0.0, String::new(), String::new(), String::new(), DownloadStatus::Downloading)
                }
            };

            emit_progress(
                &app_out,
                ProgressEvent {
                    id: id_out.clone(),
                    status,
                    progress,
                    speed,
                    eta,
                    size,
                    error: None,
                    output_file: None,
                    log_line: Some(line_clone),
                },
            );
        }
    });

    // Spawn stderr reader (for errors and info)
    let app_err = app.clone();
    let id_err = id.clone();
    let downloads_err = downloads.clone();

    let stderr_handle = tokio::spawn(async move {
        let Some(stderr) = stderr else { return };
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            update_download_state(&downloads_err, &id_err, |d| {
                d.log.push(format!("[err] {}", line));
                if d.log.len() > 200 {
                    d.log.remove(0);
                }
            });
            emit_progress(
                &app_err,
                ProgressEvent {
                    id: id_err.clone(),
                    status: DownloadStatus::Downloading,
                    progress: 0.0,
                    speed: String::new(),
                    eta: String::new(),
                    size: String::new(),
                    error: None,
                    output_file: None,
                    log_line: Some(format!("[err] {}", line)),
                },
            );
        }
    });

    // Wait for child process to finish
    let exit_status = child.wait().await;

    // Clean up readers
    stdout_handle.abort();
    stderr_handle.abort();
    pids.lock().unwrap().remove(&id);

    match exit_status {
        Ok(status) if status.success() => {
            // Scan directory for output file
            let output_file = find_output_file(&dl_dir);

            update_download_state(&downloads, &id, |d| {
                d.status = DownloadStatus::Completed;
                d.progress = 100.0;
                d.output_file = output_file.clone();
                d.log.push("✓ Download completed".into());
            });

            save_state(&app.state::<AppState>());

            emit_progress(
                &app,
                ProgressEvent {
                    id: id.clone(),
                    status: DownloadStatus::Completed,
                    progress: 100.0,
                    speed: String::new(),
                    eta: String::new(),
                    size: String::new(),
                    error: None,
                    output_file,
                    log_line: Some("✓ Download completed".into()),
                },
            );
        }

        Ok(_) => {
            // Check if it was cancelled (status already changed)
            let already_cancelled = {
                let dls = downloads.lock().unwrap();
                dls.iter()
                    .find(|d| d.id == id)
                    .map(|d| d.status == DownloadStatus::Cancelled)
                    .unwrap_or(false)
            };

            if !already_cancelled {
                finish_with_error(&downloads, &pids, &app, &id, "yt-dlp exited with an error. Check the log for details.");
            }
        }

        Err(e) => {
            finish_with_error(&downloads, &pids, &app, &id, &format!("Process error: {}", e));
        }
    }
}

fn find_output_file(dir: &PathBuf) -> Option<String> {
    std::fs::read_dir(dir).ok()?.flatten().find_map(|entry| {
        let path = entry.path();
        if path.is_file() {
            Some(path.to_string_lossy().to_string())
        } else {
            None
        }
    })
}

fn finish_with_error(
    downloads: &Arc<Mutex<Vec<Download>>>,
    pids: &Arc<Mutex<HashMap<String, u32>>>,
    app: &AppHandle,
    id: &str,
    msg: &str,
) {
    pids.lock().unwrap().remove(id);
    update_download_state(downloads, id, |d| {
        d.status = DownloadStatus::Failed;
        d.error = Some(msg.to_string());
        d.log.push(format!("✗ Error: {}", msg));
    });
    save_state(&app.state::<AppState>());
    emit_progress(
        app,
        ProgressEvent {
            id: id.to_string(),
            status: DownloadStatus::Failed,
            progress: 0.0,
            speed: String::new(),
            eta: String::new(),
            size: String::new(),
            error: Some(msg.to_string()),
            output_file: None,
            log_line: Some(format!("✗ {}", msg)),
        },
    );
}

fn kill_pid(pid: u32) {
    #[cfg(unix)]
    {
        let _ = std::process::Command::new("kill")
            .args(["-9", &pid.to_string()])
            .spawn();
    }

    #[cfg(windows)]
    {
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/PID", &pid.to_string()])
            .spawn();
    }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

fn main() {
    // Determine default output directory
    let default_out = dirs::download_dir()
        .or_else(|| dirs::home_dir())
        .unwrap_or_else(|| PathBuf::from("."))
        .join("StreamDL");

    let state_path = state_file_path();
    let mut initial_downloads: Vec<Download> = Vec::new();
    let mut initial_output_dir = default_out;

    if let Ok(content) = std::fs::read_to_string(&state_path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&content) {
            if let Some(dls) = val.get("downloads").and_then(|v| serde_json::from_value::<Vec<Download>>(v.clone()).ok()) {
                // Reset any active downloads to failed
                initial_downloads = dls.into_iter().map(|mut d| {
                    if d.status == DownloadStatus::Downloading || d.status == DownloadStatus::Processing {
                        d.status = DownloadStatus::Failed;
                        d.error = Some("Interrupted before completion".to_string());
                    }
                    d
                }).collect();
            }
            if let Some(dir) = val.get("output_dir").and_then(|v| v.as_str()) {
                initial_output_dir = PathBuf::from(dir);
            }
        }
    }

    std::fs::create_dir_all(&initial_output_dir).ok();

    let state = AppState {
        downloads: Arc::new(Mutex::new(initial_downloads)),
        output_dir: Arc::new(Mutex::new(initial_output_dir)),
        pids: Arc::new(Mutex::new(HashMap::new())),
    };

    tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            check_dependencies,
            parse_curl_command,
            detect_url_type,
            fetch_formats,
            add_download,
            get_downloads,
            remove_download,
            clear_completed,
            import_from_file,
            start_download,
            cancel_download,
            set_output_dir,
            get_output_dir,
            open_output_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
