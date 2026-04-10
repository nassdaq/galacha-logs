//! Video generation from session frames.
//! Loads frame events, composites diffs onto base frames using the `image` crate,
//! then runs ffmpeg to produce an mp4 with variable frame rate.

use crate::error::AppError;
use crate::storage::StorageBackend;
use crate::AppState;
use image::{DynamicImage, GenericImage, GenericImageView};
use serde_json::Value;
use tempfile::tempdir;
use tokio::process::Command;
use uuid::Uuid;

#[derive(Debug, Clone)]
struct Frame {
    timestamp: i64,
    kind: String, // "screen_snapshot" or "screen_diff"
    x: i64,
    y: i64,
    width: u32,
    height: u32,
    format: String,
    frame_ref: Option<String>,
    inline_data: Option<Vec<u8>>, // base64-decoded if present
}

/// Parse frame events from raw session events.
fn parse_frames(events: &[Value]) -> Vec<Frame> {
    let mut out = Vec::new();
    for e in events {
        let t = e.get("type").and_then(|v| v.as_str()).unwrap_or("");
        if t != "screen_snapshot" && t != "screen_diff" {
            continue;
        }
        let timestamp = e.get("timestamp").and_then(|v| v.as_i64()).unwrap_or(0);
        let x = e.get("x").and_then(|v| v.as_i64()).unwrap_or(0);
        let y = e.get("y").and_then(|v| v.as_i64()).unwrap_or(0);
        let width = e.get("width").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        let height = e.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        let format = e
            .get("format")
            .and_then(|v| v.as_str())
            .unwrap_or("jpeg")
            .to_string();
        let frame_ref = e
            .get("frame_ref")
            .and_then(|v| v.as_str())
            .map(String::from);
        let inline_data = e.get("data").and_then(|v| v.as_str()).and_then(|s| {
            use base64::Engine;
            base64::engine::general_purpose::STANDARD.decode(s).ok()
        });

        if frame_ref.is_none() && inline_data.is_none() {
            continue;
        }

        out.push(Frame {
            timestamp,
            kind: t.to_string(),
            x,
            y,
            width,
            height,
            format,
            frame_ref,
            inline_data,
        });
    }
    out.sort_by_key(|f| f.timestamp);
    out
}

/// Fetch raw frame bytes — from inline data or storage.
async fn fetch_frame_bytes(
    state: &AppState,
    project_id: Uuid,
    session_id: Uuid,
    frame: &Frame,
) -> Result<Vec<u8>, AppError> {
    if let Some(ref data) = frame.inline_data {
        return Ok(data.clone());
    }
    if let Some(ref ref_name) = frame.frame_ref {
        let path = format!("{}/{}/frames/{}", project_id, session_id, ref_name);
        return state.storage.read_segment(&path).await;
    }
    Err(AppError::Internal("Frame has no data source".to_string()))
}

/// Composite diffs onto a running base image to produce a sequence of full frames.
/// Returns (timestamp, jpeg_bytes) pairs.
async fn composite_frames(
    state: &AppState,
    project_id: Uuid,
    session_id: Uuid,
    frames: &[Frame],
) -> Result<Vec<(i64, Vec<u8>)>, AppError> {
    let mut composited: Vec<(i64, Vec<u8>)> = Vec::new();
    let mut current: Option<DynamicImage> = None;

    for frame in frames {
        let bytes = match fetch_frame_bytes(state, project_id, session_id, frame).await {
            Ok(b) => b,
            Err(_) => continue, // skip missing frames
        };

        let img = match image::load_from_memory(&bytes) {
            Ok(i) => i,
            Err(_) => continue,
        };

        if frame.kind == "screen_snapshot" {
            current = Some(img.clone());
        } else if frame.kind == "screen_diff" {
            if let Some(ref mut base) = current {
                // Composite the diff region onto the base
                let dst_x = frame.x.max(0) as u32;
                let dst_y = frame.y.max(0) as u32;
                if dst_x < base.width() && dst_y < base.height() {
                    // Bounds-check the copy
                    let max_w = (base.width() - dst_x).min(img.width());
                    let max_h = (base.height() - dst_y).min(img.height());
                    for py in 0..max_h {
                        for px in 0..max_w {
                            let pixel = img.get_pixel(px, py);
                            base.put_pixel(dst_x + px, dst_y + py, pixel);
                        }
                    }
                }
            } else {
                // Diff without a base — use it as-is
                current = Some(img.clone());
            }
        }

        // Encode current state as JPEG for ffmpeg
        if let Some(ref c) = current {
            let mut buf = Vec::new();
            let mut cursor = std::io::Cursor::new(&mut buf);
            if c.write_to(&mut cursor, image::ImageFormat::Jpeg).is_ok() {
                composited.push((frame.timestamp, buf));
            }
        }
    }

    Ok(composited)
}

/// Run ffmpeg to assemble composited frames into an mp4 with variable frame rate.
async fn run_ffmpeg(frames: &[(i64, Vec<u8>)]) -> Result<Vec<u8>, AppError> {
    if frames.is_empty() {
        return Err(AppError::BadRequest("No frames to encode".to_string()));
    }

    let temp = tempdir().map_err(|e| AppError::Internal(format!("tempdir: {}", e)))?;
    let dir = temp.path();

    // Write frames + concat list with per-frame durations
    let mut concat = String::new();
    for (i, (ts, data)) in frames.iter().enumerate() {
        let path = dir.join(format!("f_{:05}.jpg", i));
        std::fs::write(&path, data).map_err(|e| AppError::Internal(format!("write frame: {}", e)))?;

        // Duration = gap to next frame (or 1s for last frame)
        let duration_ms = if i + 1 < frames.len() {
            (frames[i + 1].0 - ts).max(100)
        } else {
            1000
        };
        let duration_s = duration_ms as f64 / 1000.0;

        concat.push_str(&format!("file '{}'\n", path.display()));
        concat.push_str(&format!("duration {:.3}\n", duration_s));
    }
    // Repeat last frame (ffmpeg concat demuxer quirk — last frame duration is ignored)
    if let Some((_, last)) = frames.last() {
        let path = dir.join(format!("f_{:05}_last.jpg", frames.len()));
        std::fs::write(&path, last).map_err(|e| AppError::Internal(format!("write frame: {}", e)))?;
        concat.push_str(&format!("file '{}'\n", path.display()));
    }

    let concat_path = dir.join("concat.txt");
    std::fs::write(&concat_path, concat)
        .map_err(|e| AppError::Internal(format!("write concat: {}", e)))?;

    let output_path = dir.join("output.mp4");

    let output = Command::new("ffmpeg")
        .arg("-y") // overwrite
        .arg("-f").arg("concat")
        .arg("-safe").arg("0")
        .arg("-i").arg(&concat_path)
        .arg("-vsync").arg("vfr")
        .arg("-c:v").arg("libx264")
        .arg("-preset").arg("ultrafast")
        .arg("-crf").arg("28")
        .arg("-pix_fmt").arg("yuv420p")
        .arg("-vf").arg("pad=ceil(iw/2)*2:ceil(ih/2)*2") // H.264 requires even dimensions
        .arg("-movflags").arg("+faststart")
        .arg(&output_path)
        .output()
        .await
        .map_err(|e| AppError::Internal(format!("ffmpeg spawn failed: {}", e)))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::Internal(format!(
            "ffmpeg failed: {}",
            stderr.lines().last().unwrap_or("")
        )));
    }

    let mp4 = std::fs::read(&output_path)
        .map_err(|e| AppError::Internal(format!("read output: {}", e)))?;

    // temp dir auto-cleaned on drop
    Ok(mp4)
}

/// Generate an mp4 video from a session's screen frames.
/// Returns cached mp4 if available, otherwise generates and caches.
pub async fn generate_session_video(
    state: &AppState,
    project_id: Uuid,
    session_id: Uuid,
    events: &[Value],
) -> Result<Vec<u8>, AppError> {
    // Check cache first
    let cache_path = format!("{}/{}/replay.mp4", project_id, session_id);
    if let Ok(cached) = state.storage.read_segment(&cache_path).await {
        tracing::info!("Video cache hit: {}", cache_path);
        return Ok(cached);
    }

    tracing::info!("Generating video for session {}", session_id);

    let frames = parse_frames(events);
    if frames.is_empty() {
        return Err(AppError::NotFound("No frames in session".to_string()));
    }

    tracing::info!("Compositing {} frames", frames.len());
    let composited = composite_frames(state, project_id, session_id, &frames).await?;

    tracing::info!("Encoding {} composited frames with ffmpeg", composited.len());
    let mp4 = run_ffmpeg(&composited).await?;

    tracing::info!("Video generated: {} bytes", mp4.len());

    // Cache for next time
    if let Err(e) = state.storage.store_segment(&cache_path, &mp4).await {
        tracing::warn!("Failed to cache video: {:?}", e);
    }

    Ok(mp4)
}
