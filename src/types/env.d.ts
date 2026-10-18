declare namespace NodeJS {
  interface ProcessEnv {
    NODE_ENV: "development" | "production" | "test";
    PORT?: string;
    MONGO_URI: string;
    JWT_ACCESS_SECRET: string;
    JWT_REFRESH_SECRET: string;
    JWT_ACCESS_EXPIRES_IN?: string;
    JWT_REFRESH_EXPIRES_IN?: string;
    BCRYPT_ROUNDS?: string;
    PARTNER_CREDENTIAL_ENCRYPTION_KEY?: string;
    BASE_URL?: string;
    FRONTEND_URL?: string;
    CORS_ORIGINS?: string;
    SMTP_USER?: string;
    SMTP_PASS?: string;
    SMTP_FROM?: string;
    SUPABASE_STORAGE_BUCKET?: string;
    SUPABASE_REGION?: string;
    SUPABASE_S3_ACCESS_KEY_ID?: string;
    SUPABASE_S3_SECRET_ACCESS_KEY?: string;
    // Courier dispatch (M3)
    REDIS_URL?: string;
    BOXD_BASE_URL?: string;
    BOXD_API_TOKEN?: string;
  }
}
