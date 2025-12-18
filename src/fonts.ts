import fs from 'fs/promises';
import path from 'path';
import { config } from './config';

const allowedExt = new Set(['.ttf', '.otf', '.woff', '.woff2']);

export type FontEntry = {
  name: string;
  file: string;
  url: string;
};

export const listFonts = async (): Promise<FontEntry[]> => {
  try {
    const entries = await fs.readdir(config.storage.fontsDir, { withFileTypes: true });
    return entries
      .filter((d) => d.isFile() && allowedExt.has(path.extname(d.name).toLowerCase()))
      .map((d) => {
        const parsed = path.parse(d.name);
        return {
          name: parsed.name,
          file: d.name,
          url: `/fonts/${encodeURIComponent(d.name)}`
        };
      });
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
};

export const getFontFilePath = (file: string): string => {
  const fullPath = path.resolve(path.join(config.storage.fontsDir, file));
  const base = path.resolve(config.storage.fontsDir);
  if (fullPath !== base && !fullPath.startsWith(base + path.sep)) {
    throw new Error('invalid_path');
  }
  return fullPath;
};
