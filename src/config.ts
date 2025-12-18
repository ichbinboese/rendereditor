import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

const num = (value: string | undefined, fallback: number) => {
  const parsed = value ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const config = {
  port: num(process.env.PORT, 3000),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: num(process.env.DB_PORT, 3307),
    user: process.env.DB_USER || 'appuser',
    password: process.env.DB_PASSWORD || 'apppass',
    database: process.env.DB_NAME || 'designeditor',
    connectionLimit: num(process.env.DB_POOL_SIZE, 10)
  },
  auth: {
    jwtSecret: process.env.JWT_SECRET || '',
    jwtIssuer: process.env.JWT_ISSUER,
    jwtAudience: process.env.JWT_AUDIENCE,
    apiToken: process.env.API_TOKEN // Fallback: statisches Token für Tests
  },
  storage: {
    basePath: process.env.STORAGE_PATH || path.join(process.cwd(), 'storage'),
    renderDir:
      process.env.RENDER_OUTPUT_DIR ||
      path.join(process.env.STORAGE_PATH || path.join(process.cwd(), 'storage'), 'renderings'),
    uploadsDir:
      process.env.UPLOADS_DIR ||
      path.join(process.env.STORAGE_PATH || path.join(process.cwd(), 'storage'), 'uploads'),
    fontsDir: process.env.FONTS_PATH || path.join(process.cwd(), 'fonts')
  },
  webhook: {
    secret: process.env.WEBHOOK_SECRET || '',
    shopwareUrl: process.env.SHOPWARE_WEBHOOK_URL,
    timeoutMs: num(process.env.WEBHOOK_TIMEOUT_MS, 5000)
  }
};
