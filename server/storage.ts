import { S3Client, PutObjectCommand, CopyObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ENV } from './_core/env';

const s3Client = new S3Client({
  region: "ap-southeast-1",
  credentials: {
    accessKeyId: ENV.s3AccessKey || '',
    secretAccessKey: ENV.s3SecretKey || '',
  },
  endpoint: ENV.s3Endpoint || undefined,
  forcePathStyle: true,
});

function buildPublicUrl(key: string): string {
  const bucket = ENV.s3Bucket || '';
  if (ENV.s3Endpoint && !ENV.s3Endpoint.includes("amazonaws.com")) {
    return `${ENV.s3Endpoint.replace(/\/+$/, "")}/${bucket}/${key}`;
  }
  return `https://${bucket}.s3.ap-southeast-1.amazonaws.com/${key}`;
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
  cacheControl?: string
): Promise<{ key: string; url: string }> {
  const key = relKey.replace(/^\/+/, "");
  const bucket = ENV.s3Bucket || '';

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: data,
    ContentType: contentType,
    ...(cacheControl ? { CacheControl: cacheControl } : {}),
  });

  try {
    await s3Client.send(command);
    return { key, url: buildPublicUrl(key) };
  } catch (error) {
    console.error("S3 upload error:", error);
    throw new Error(`Storage upload failed: ${(error as Error).message}`);
  }
}

export async function storageSetCacheControl(
  relKey: string,
  contentType: string,
  cacheControl: string
): Promise<void> {
  const key = relKey.replace(/^\/+/, "");
  const bucket = ENV.s3Bucket || '';
  const command = new CopyObjectCommand({
    Bucket: bucket,
    CopySource: `${bucket}/${encodeURIComponent(key).replace(/%2F/g, "/")}`,
    Key: key,
    ContentType: contentType,
    CacheControl: cacheControl,
    MetadataDirective: "REPLACE",
  });
  await s3Client.send(command);
}

export async function storageGet(relKey: string): Promise<{ key: string; url: string }> {
  const key = relKey.replace(/^\/+/, "");
  return { key, url: buildPublicUrl(key) };
}

/**
 * 簽發 S3 presigned PUT URL，畀 client 直接上載到 S3，跳過 server proxy。
 * Client 收到 URL 後 fetch(url, { method: 'PUT', body: file })。
 * 上載完成後再用 finalUrl 入 DB。
 */
export async function storageSignPut(
  relKey: string,
  contentType: string,
  expiresInSeconds = 300
): Promise<{ key: string; uploadUrl: string; finalUrl: string }> {
  const key = relKey.replace(/^\/+/, "");
  const bucket = ENV.s3Bucket || '';
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
  });
  const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: expiresInSeconds });
  return { key, uploadUrl, finalUrl: buildPublicUrl(key) };
}

/**
 * 從 S3 公開 URL 擷取相對 Object Key（不屬於本 bucket 則回傳 null）。
 */
export function extractS3KeyFromUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const bucket = ENV.s3Bucket || "";
  if (!bucket) return null;
  try {
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname).replace(/^\/+/, "");
    // AWS standard virtual-hosted style: https://<bucket>.s3.<region>.amazonaws.com/<key>
    if (u.hostname.startsWith(`${bucket}.s3.`)) {
      return path || null;
    }
    // Path-style / custom endpoint: https://<endpoint>/<bucket>/<key>
    if (path.startsWith(`${bucket}/`)) {
      return path.slice(bucket.length + 1) || null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 從 S3 刪除指定物件（用於更換或刪除貨品影片與縮圖時避免孤兒檔）。
 */
export async function storageDelete(relKey: string): Promise<void> {
  const key = relKey.replace(/^\/+/, "");
  if (!key) return;
  const bucket = ENV.s3Bucket || "";
  if (!bucket) return;
  const command = new DeleteObjectCommand({
    Bucket: bucket,
    Key: key,
  });
  await s3Client.send(command);
}
