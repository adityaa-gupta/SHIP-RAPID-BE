import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import path from "path";

// Private S3 bucket. Credentials come from the default AWS chain:
// the EC2 instance role in production, or AWS_PROFILE locally.
const BUCKET = process.env.S3_BUCKET || "shiprapid-uploads";
const REGION = process.env.S3_REGION || "ap-southeast-2";

const s3 = new S3Client({ region: REGION });

// Signed download links expire after this many seconds.
const SIGNED_URL_TTL_SECONDS = 60 * 60;

// Legacy records stored full Supabase public URLs. Those are returned as-is.
const isLegacyUrl = (value: string) => /^https?:\/\//.test(value);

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

  // Store the object key. getSignedFileUrl turns it into a link for the browser.
  return key;
};

/**
 * Generic upload helper for non-KYC artefacts (e.g. international order documents).
 * Caller controls the storage path prefix. Returns the object key.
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
  return key;
};

/**
 * Short-lived download link for a stored value. Legacy full URLs pass through
 * unchanged. Call this on every response that sends a file reference to a browser.
 */
export const getSignedFileUrl = async (value: string): Promise<string> => {
  if (!value || isLegacyUrl(value)) return value;
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: BUCKET, Key: value }),
    { expiresIn: SIGNED_URL_TTL_SECONDS },
  );
};

export const deleteFile = async (value: string): Promise<void> => {
  // Legacy Supabase URLs are not objects in this bucket, so skip them.
  if (!value || isLegacyUrl(value)) return;
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: value }));
};

/**
 * Prepare a KYC or order record for a response: converts Mongoose docs to plain
 * objects and replaces stored file references (documents[].filePath, labelUrl)
 * with short-lived signed links. Use it on every response that returns these records.
 */
export const signFileFields = async <T>(record: T): Promise<T> => {
  if (!record) return record;
  const maybeDoc = record as unknown as { toObject?: () => Record<string, unknown> };
  const plain: Record<string, unknown> =
    typeof maybeDoc.toObject === "function"
      ? maybeDoc.toObject()
      : { ...(record as unknown as Record<string, unknown>) };

  if (Array.isArray(plain.documents)) {
    plain.documents = await Promise.all(
      (plain.documents as Array<Record<string, unknown>>).map(async (d) => ({
        ...d,
        filePath: await getSignedFileUrl(String(d.filePath ?? "")),
      })),
    );
  }
  if (typeof plain.labelUrl === "string" && plain.labelUrl) {
    plain.labelUrl = await getSignedFileUrl(plain.labelUrl);
  }
  return plain as T;
};
