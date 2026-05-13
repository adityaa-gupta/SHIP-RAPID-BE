declare namespace NodeJS {
  interface ProcessEnv {
    NODE_ENV: 'development' | 'production' | 'test';
    PORT?: string;
    MONGO_URI: string;
    JWT_ACCESS_SECRET: string;
    JWT_REFRESH_SECRET: string;
    JWT_ACCESS_EXPIRES_IN?: string;
    JWT_REFRESH_EXPIRES_IN?: string;
    BCRYPT_ROUNDS?: string;
    PARTNER_CREDENTIAL_ENCRYPTION_KEY?: string;
    BASE_URL?: string;
    CORS_ORIGINS?: string;
  }
}
