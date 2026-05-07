import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env';

const s3Client = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT || undefined,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
  },
  forcePathStyle: !!env.S3_ENDPOINT, // Required for R2
});

// ─── CORE OPERATIONS ───────────────────────────────────────────────────────

export const uploadFile = async ({
  key,
  body,
  contentType,
  isPublic = false,
}: {
  key: string;
  body: Buffer | Uint8Array | string;
  contentType: string;
  isPublic?: boolean;
}): Promise<string> => {
  const command = new PutObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
    Body: body,
    ContentType: contentType,
    ...(isPublic && { ACL: 'public-read' }),
  });

  await s3Client.send(command);

  // Return public URL for public files, key for private files
  if (isPublic && env.S3_PUBLIC_URL) {
    return `${env.S3_PUBLIC_URL}/${key}`;
  }
  return key;
};

export const deleteFile = async (key: string): Promise<void> => {
  const command = new DeleteObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
  });
  await s3Client.send(command);
};

export const getSignedDownloadUrl = async (
  key: string,
  expiresInSeconds: number = 3600
): Promise<string> => {
  const command = new GetObjectCommand({
    Bucket: env.S3_BUCKET_NAME,
    Key: key,
  });
  return getSignedUrl(s3Client, command, { expiresIn: expiresInSeconds });
};

export const fileExists = async (key: string): Promise<boolean> => {
  try {
    await s3Client.send(new HeadObjectCommand({ Bucket: env.S3_BUCKET_NAME, Key: key }));
    return true;
  } catch {
    return false;
  }
};

// Download a file from an external URL and upload to R2
export const downloadAndStore = async ({
  sourceUrl,
  destKey,
  contentType,
}: {
  sourceUrl: string;
  destKey: string;
  contentType: string;
}): Promise<string> => {
  const response = await fetch(sourceUrl);
  if (!response.ok) throw new Error(`Failed to download from ${sourceUrl}: ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return uploadFile({ key: destKey, body: buffer, contentType });
};

// ─── TYPED KEY BUILDERS ────────────────────────────────────────────────────
// These ensure consistent, predictable key paths across all services

export const StorageKeys = {
  avatar: (userId: string) => `avatars/${userId}.jpg`,
  recording: (userId: string, callId: string) => `recordings/${userId}/${callId}.mp3`,
  voicemail: (userId: string, voicemailId: string) => `voicemails/${userId}/${voicemailId}.mp3`,
  greeting: (userId: string, numberId: string) => `greetings/${userId}/${numberId}.mp3`,
};

// ─── CONVENIENCE HELPERS ───────────────────────────────────────────────────

export const uploadAvatar = async (userId: string, buffer: Buffer): Promise<string> => {
  const key = StorageKeys.avatar(userId);
  return uploadFile({ key, body: buffer, contentType: 'image/jpeg', isPublic: true });
};

export const uploadAudioFile = async (key: string, buffer: Buffer): Promise<void> => {
  await uploadFile({ key, body: buffer, contentType: 'audio/mpeg' });
};

export const getAudioSignedUrl = async (key: string): Promise<string> => {
  return getSignedDownloadUrl(key, 3600); // 1 hour
};

export const deleteUserFiles = async (userId: string): Promise<void> => {
  // Called on account deletion — delete avatar (other files cleaned by cron)
  await deleteFile(StorageKeys.avatar(userId)).catch(() => {});
};
