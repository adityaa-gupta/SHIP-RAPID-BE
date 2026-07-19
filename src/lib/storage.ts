import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import path from "path";

const SUPABASE_PROJECT_ID = "kbgiqaruscmxdtpoboyp";
const BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "ship-rapid";
const REGION = process.env.SUPABASE_REGION || "ap-southeast-1";

const s3 = new S3Client({
  region: REGION,
  endpoint: `https://${SUPABASE_PROJECT_ID}.storage.supabase.co/storage/v1/s3`,
  credentials: {
    accessKeyId: process.env.SUPABASE_S3_ACCESS_KEY_ID!,
    secretAccessKey: process.env.SUPABASE_S3_SECRET_ACCESS_KEY!,
  },
  forcePathStyle: true, // required for Supabase S3 compatibility
});

// Public URL format for Supabase public buckets
const getPublicUrl = (key: string) =>
  `https://${SUPABASE_PROJECT_ID}.supabase.co/storage/v1/object/public/${BUCKET}/${key}`;

export const uploadFile = async (
  userId: string,
  fieldname: string,
  buffer: Buffer,
  originalName: string,
  mimeType: string,
): Promise<string> => {
  const ext = path.extname(originalName);
  const key = `kyc/${userId}/${fieldname}-${Date.now()}${ext}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
    }),
  );

  // Return the public URL — stored directly in MongoDB
  return getPublicUrl(key);
};

/**
 * Generic upload helper for non-KYC artefacts (e.g. international order documents).
 * Caller controls the storage path prefix.
 */
export const uploadToPath = async (
  pathPrefix: string,        // e.g. `orders/<orderId>`
  fieldName: string,         // e.g. `aadhaar`
  buffer: Buffer,
  originalName: string,
  mimeType: string,
): Promise<string> => {
  const ext = path.extname(originalName);
  const key = `${pathPrefix}/${fieldName}-${Date.now()}${ext}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
    }),
  );
  return getPublicUrl(key);
};

export const deleteFile = async (publicUrl: string): Promise<void> => {
  // Extract key from the public URL
  const key = publicUrl.split(`/public/${BUCKET}/`)[1];
  if (!key) return;
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
};
