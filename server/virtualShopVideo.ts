import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";
import { sdk } from "./_core/sdk";
import { storagePut, storageDelete, extractS3KeyFromUrl } from "./storage";
import {
  assertCanManageVirtualShopItem,
  ensureVirtualShopTables,
  invalidateVirtualShopCache,
} from "./virtualShop";
import { getRawPool } from "./db";

export const MAX_RAW_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB raw upload cap (accommodates 47MB+ phone videos)
export const MAX_COMPRESSED_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB strict compressed output ceiling
const TARGET_COMPRESSED_BYTES = Math.floor(13.5 * 1024 * 1024); // Aim for <=13.5 MB to keep clean headroom under 15 MB

const ALLOWED_VIDEO_MIMES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-m4v",
  "application/octet-stream", // fallback when mobile browsers omit MIME; verified by extension + ffprobe
]);
const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".m4v"]);

interface ProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  rotation: number;
  hasAudio: boolean;
  codecName: string;
}

function runProcess(
  cmd: string,
  args: string[],
  timeoutMs = 240_000
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGKILL");
        reject(new Error(`${cmd} timed out after ${Math.round(timeoutMs / 1000)}s`));
      }
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      // Keep tail of ffmpeg stderr for diagnostics without unbounded memory
      stderr = (stderr + d.toString()).slice(-12_000);
    });
    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (code === 0) {
          resolve({ stdout, stderr });
        } else {
          reject(new Error(`${cmd} exited with code ${code}: ${stderr.slice(-500)}`));
        }
      }
    });
  });
}

async function probeVideo(filePath: string): Promise<ProbeInfo> {
  const { stdout } = await runProcess(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration,size,bit_rate",
      "-show_entries",
      "stream=codec_type,codec_name,width,height:stream_tags=rotate:stream_side_data=rotation",
      "-of",
      "json",
      filePath,
    ],
    30_000
  );
  const parsed = JSON.parse(stdout);
  const streams: any[] = Array.isArray(parsed.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s.codec_type === "video");
  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error("上載檔案不是有效的影片格式，請選擇 MP4、MOV 或 WebM 影片");
  }
  const hasAudio = streams.some((s) => s.codec_type === "audio");
  const durationSec = Number(parsed?.format?.duration ?? 0);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error("無法讀取影片時長，請確認影片檔案未損壞");
  }

  let rotation = 0;
  if (videoStream.tags?.rotate) {
    rotation = Math.abs(Number(videoStream.tags.rotate)) % 360;
  } else if (Array.isArray(videoStream.side_data_list)) {
    const rotEntry = videoStream.side_data_list.find((sd: any) => sd.rotation != null);
    if (rotEntry) rotation = Math.abs(Number(rotEntry.rotation)) % 360;
  }

  const rawW = Number(videoStream.width);
  const rawH = Number(videoStream.height);
  const swapped = rotation === 90 || rotation === 270;
  return {
    durationSec,
    width: swapped ? rawH : rawW,
    height: swapped ? rawW : rawH,
    rotation,
    hasAudio,
    codecName: String(videoStream.codec_name || "unknown"),
  };
}

function buildScaleFilter(displayWidth: number, displayHeight: number): string {
  // Landscape: fit within 1280x720 without upscaling; Portrait: fit within 720x1280 without upscaling
  const maxW = displayWidth >= displayHeight ? 1280 : 720;
  const maxH = displayWidth >= displayHeight ? 720 : 1280;
  return `scale=w='min(${maxW},iw)':h='min(${maxH},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
}

async function transcodeTo720pMp4(params: {
  inputPath: string;
  outputPath: string;
  probe: ProbeInfo;
  videoKbps: number;
  audioKbps: number;
}): Promise<void> {
  const vf = buildScaleFilter(params.probe.width, params.probe.height);
  const maxRateKbps = Math.round(params.videoKbps * 1.15);
  const bufSizeKbps = Math.round(params.videoKbps * 2);

  const args: string[] = [
    "-y",
    "-i",
    params.inputPath,
    "-map",
    "0:v:0",
    ...(params.probe.hasAudio ? ["-map", "0:a:0?"] : []),
    "-vf",
    vf,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-profile:v",
    "high",
    "-level",
    "4.1",
    "-pix_fmt",
    "yuv420p",
    "-b:v",
    `${params.videoKbps}k`,
    "-maxrate",
    `${maxRateKbps}k`,
    "-bufsize",
    `${bufSizeKbps}k`,
    "-movflags",
    "+faststart",
  ];

  if (params.probe.hasAudio) {
    args.push("-c:a", "aac", "-b:a", `${params.audioKbps}k`, "-ac", "2");
  } else {
    args.push("-an");
  }

  args.push(params.outputPath);
  await runProcess("ffmpeg", args, 240_000);
}

async function generatePosterJpg(params: {
  inputPath: string;
  posterPath: string;
  probe: ProbeInfo;
}): Promise<void> {
  const seekSec = Math.min(1.0, Math.max(0, params.probe.durationSec / 3));
  const vf = buildScaleFilter(params.probe.width, params.probe.height);
  await runProcess(
    "ffmpeg",
    [
      "-y",
      "-ss",
      seekSec.toFixed(2),
      "-i",
      params.inputPath,
      "-frames:v",
      "1",
      "-vf",
      vf,
      "-q:v",
      "3",
      params.posterPath,
    ],
    30_000
  );
}

async function safeDeleteS3ByUrl(url: string | null | undefined): Promise<void> {
  const key = extractS3KeyFromUrl(url);
  if (!key) return;
  try {
    await storageDelete(key);
  } catch (err) {
    console.warn("[virtualShopVideo] Failed to delete old S3 object:", key, (err as Error)?.message);
  }
}

/**
 * 刪除虛擬商店貨品影片（只限擁有商戶或超級管理員），同時刪除 S3 影片與 poster 避免孤兒檔。
 */
export async function deleteVirtualShopItemVideo(params: {
  itemId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; itemId: number; deletedKeys: string[] }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;

  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT videoUrl, videoPosterUrl FROM virtual_shop_items WHERE id = ? LIMIT 1`,
    [params.itemId]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  const oldVideoUrl: string | null = row?.videoUrl ? String(row.videoUrl) : null;
  const oldPosterUrl: string | null = row?.videoPosterUrl ? String(row.videoPosterUrl) : null;

  await pool.execute(
    `UPDATE virtual_shop_items
     SET videoUrl = NULL, videoPosterUrl = NULL, videoDurationSec = NULL, videoSizeBytes = NULL
     WHERE id = ?`,
    [params.itemId]
  );

  invalidateVirtualShopCache(auth.shopId);

  const deletedKeys: string[] = [];
  for (const url of [oldVideoUrl, oldPosterUrl]) {
    const key = extractS3KeyFromUrl(url);
    if (key) {
      await safeDeleteS3ByUrl(url);
      deletedKeys.push(key);
    }
  }

  return { ok: true, itemId: params.itemId, deletedKeys };
}

/**
 * Express 串流上傳並自動轉碼壓縮虛擬商店貨品影片（POST /api/virtual-shop/item-video/:itemId）。
 * - 權限：嚴格驗證登入 session + 該商店擁有商戶或超級管理員。
 * - 格式：MP4 / MOV / WebM，原檔上限 100MB。
 * - 轉碼：H.264/AAC MP4、720p（橫片 ≤1280×720、直片 ≤720×1280、不放大）、faststart、≤15MB + poster JPG。
 * - 原子切換：新檔成功上載 S3 並更新 DB 後才刪除舊 S3 物件；任何失敗均保留原有影片。
 */
export async function handleVirtualShopItemVideoUpload(
  req: ExpressRequest,
  res: ExpressResponse
): Promise<void> {
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    res.status(400).json({ error: "貨品 ID 無效" });
    return;
  }

  // 1. Authenticate user via existing session cookie
  let user: any = null;
  try {
    user = await sdk.authenticateRequest(req);
  } catch {
    user = null;
  }
  if (!user) {
    res.status(401).json({ error: "請先登入商戶或管理員帳號" });
    return;
  }

  // 2. Enforce owning merchant or super admin
  const auth = await assertCanManageVirtualShopItem(itemId, { id: user.id, role: user.role });
  if (!auth.ok) {
    res.status(auth.code === "FORBIDDEN" ? 403 : 404).json({ error: auth.message });
    return;
  }

  // 3. Validate MIME type & file extension
  const rawContentType = String(req.headers["content-type"] || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const rawFileNameHeader = String(req.headers["x-file-name"] || "");
  let decodedFileName = "video.mp4";
  try {
    decodedFileName = rawFileNameHeader ? decodeURIComponent(rawFileNameHeader) : "video.mp4";
  } catch {
    decodedFileName = "video.mp4";
  }
  const ext = path.extname(decodedFileName).toLowerCase() || (rawContentType === "video/quicktime" ? ".mov" : rawContentType === "video/webm" ? ".webm" : ".mp4");

  const mimeOk = !rawContentType || ALLOWED_VIDEO_MIMES.has(rawContentType);
  const extOk = ALLOWED_VIDEO_EXTS.has(ext);
  if (!mimeOk || !extOk) {
    res.status(400).json({
      error: "影片格式不支援，只接受 MP4、MOV 或 WebM 格式",
    });
    return;
  }

  const contentLength = Number(req.headers["content-length"] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_RAW_VIDEO_BYTES) {
    res.status(413).json({
      error: `影片原檔超過 100MB 上限（目前約 ${(contentLength / (1024 * 1024)).toFixed(1)} MB）`,
    });
    return;
  }

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), `vshop-vid-${itemId}-`));
  const inputPath = path.join(tmpDir, `input${ext}`);
  const outputPath = path.join(tmpDir, `output.mp4`);
  const posterPath = path.join(tmpDir, `poster.jpg`);

  try {
    // 4. Stream raw body directly to temp file with strict 100MB guard
    let totalReceived = 0;
    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(inputPath);
      let aborted = false;

      req.on("data", (chunk: Buffer) => {
        if (aborted) return;
        totalReceived += chunk.length;
        if (totalReceived > MAX_RAW_VIDEO_BYTES) {
          aborted = true;
          ws.destroy();
          req.resume();
          reject(Object.assign(new Error("影片原檔超過 100MB 上限"), { statusCode: 413 }));
          return;
        }
        if (!ws.write(chunk)) {
          req.pause();
          ws.once("drain", () => req.resume());
        }
      });
      req.on("end", () => {
        if (!aborted) ws.end();
      });
      req.on("error", (err) => {
        if (!aborted) {
          aborted = true;
          ws.destroy();
          reject(err);
        }
      });
      ws.on("finish", () => {
        if (!aborted) resolve();
      });
      ws.on("error", (err) => {
        if (!aborted) {
          aborted = true;
          reject(err);
        }
      });
    });

    if (totalReceived === 0) {
      res.status(400).json({ error: "未收到影片內容，請重新選擇檔案" });
      return;
    }

    // 5. Probe uploaded video
    const probe = await probeVideo(inputPath);

    // 6. Compute duration-aware bitrate so output <= 15 MB
    const audioKbps = probe.durationSec > 90 ? 96 : 128;
    const rawTargetVideoKbps =
      Math.floor((TARGET_COMPRESSED_BYTES * 8) / Math.max(1, probe.durationSec) / 1000) -
      (probe.hasAudio ? audioKbps : 0);
    let videoKbps = Math.max(250, Math.min(2800, rawTargetVideoKbps));

    await transcodeTo720pMp4({
      inputPath,
      outputPath,
      probe,
      videoKbps,
      audioKbps,
    });

    let outStat = await fsp.stat(outputPath);
    if (outStat.size > MAX_COMPRESSED_VIDEO_BYTES) {
      // Safety 2nd pass with tighter bitrate to guarantee <= 15 MB
      const ratio = (13.0 * 1024 * 1024) / outStat.size;
      videoKbps = Math.max(200, Math.floor(videoKbps * ratio));
      await transcodeTo720pMp4({
        inputPath,
        outputPath,
        probe,
        videoKbps,
        audioKbps: Math.min(audioKbps, 96),
      });
      outStat = await fsp.stat(outputPath);
      if (outStat.size > MAX_COMPRESSED_VIDEO_BYTES) {
        throw new Error("影片壓縮後仍超過 15MB 上限，請縮短影片時長後再試");
      }
    }

    // 7. Generate poster thumbnail from compressed MP4
    const outProbe = await probeVideo(outputPath);
    await generatePosterJpg({
      inputPath: outputPath,
      posterPath,
      probe: outProbe,
    });

    // 8. Fetch old video/poster URLs BEFORE updating DB (deleted only AFTER new S3 + DB succeed)
    await ensureVirtualShopTables();
    const pool = await getRawPool();
    const [oldRowsRaw]: any = await pool.execute(
      `SELECT videoUrl, videoPosterUrl FROM virtual_shop_items WHERE id = ? LIMIT 1`,
      [itemId]
    );
    const oldRow = (Array.isArray(oldRowsRaw[0]) ? oldRowsRaw[0] : oldRowsRaw)?.[0];
    const oldVideoUrl: string | null = oldRow?.videoUrl ? String(oldRow.videoUrl) : null;
    const oldPosterUrl: string | null = oldRow?.videoPosterUrl ? String(oldRow.videoPosterUrl) : null;

    // 9. Upload compressed MP4 + poster JPG to S3
    const videoBuf = await fsp.readFile(outputPath);
    const posterBuf = await fsp.readFile(posterPath);
    const hash = crypto.createHash("sha256").update(videoBuf).digest("hex").slice(0, 12);
    const stamp = Date.now();
    const videoRelKey = `virtual-shop/${auth.merchantUserId}/items/${itemId}/video_${stamp}_${hash}.mp4`;
    const posterRelKey = `virtual-shop/${auth.merchantUserId}/items/${itemId}/video_${stamp}_${hash}_poster.jpg`;

    const [{ url: videoUrl }, { url: videoPosterUrl }] = await Promise.all([
      storagePut(videoRelKey, videoBuf, "video/mp4", "public, max-age=31536000, immutable"),
      storagePut(posterRelKey, posterBuf, "image/jpeg", "public, max-age=31536000, immutable"),
    ]);

    const roundedDurationSec = Math.max(1, Math.round(outProbe.durationSec));
    const compressedSizeBytes = videoBuf.length;

    // 10. Persist to DB & invalidate cache
    await pool.execute(
      `UPDATE virtual_shop_items
       SET videoUrl = ?, videoPosterUrl = ?, videoDurationSec = ?, videoSizeBytes = ?
       WHERE id = ?`,
      [videoUrl, videoPosterUrl, roundedDurationSec, compressedSizeBytes, itemId]
    );
    invalidateVirtualShopCache(auth.shopId);

    // 11. Delete old S3 video & poster objects now that replacement succeeded
    if (oldVideoUrl && oldVideoUrl !== videoUrl) {
      await safeDeleteS3ByUrl(oldVideoUrl);
    }
    if (oldPosterUrl && oldPosterUrl !== videoPosterUrl) {
      await safeDeleteS3ByUrl(oldPosterUrl);
    }

    res.status(200).json({
      ok: true,
      itemId,
      videoUrl,
      videoPosterUrl,
      videoDurationSec: roundedDurationSec,
      videoSizeBytes: compressedSizeBytes,
      width: outProbe.width,
      height: outProbe.height,
      bitrateKbps: Math.round((compressedSizeBytes * 8) / Math.max(1, outProbe.durationSec) / 1000),
      originalSizeBytes: totalReceived,
      originalWidth: probe.width,
      originalHeight: probe.height,
      originalDurationSec: Number(probe.durationSec.toFixed(2)),
    });
  } catch (err: any) {
    const statusCode = Number(err?.statusCode) || 500;
    console.error("[virtualShopVideo] Upload/transcode error:", err?.message || err);
    res.status(statusCode).json({
      error: err?.message || "影片處理失敗，原有影片已保留，請稍後再試",
    });
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
