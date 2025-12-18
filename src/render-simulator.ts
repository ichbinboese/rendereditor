import { promises as fs, createWriteStream } from 'fs';
import path from 'path';
import {
  getProjectForVersion,
  getProjectVersionById,
  getRenderJob,
  getUpload,
  upsertShopwareMapping,
  updateRenderJobStatus
} from './db';
import { config } from './config';
import PDFDocument from 'pdfkit';
import type * as PDFKit from 'pdfkit';
import { sendRenderCompleteWebhook } from './webhook';

const ensureDir = async (dir: string) => {
  await fs.mkdir(dir, { recursive: true });
};

const mmToPt = (mm: number) => mm * 2.8346456693;
const mmToInch = (mm: number) => mm / 25.4;

const loadFonts = async (doc: PDFKit.PDFDocument) => {
  try {
    const entries = await fs.readdir(config.storage.fontsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!['.ttf', '.otf', '.woff', '.woff2'].includes(ext)) continue;
      const fontPath = path.join(config.storage.fontsDir, entry.name);
      const fontName = path.parse(entry.name).name;
      try {
        doc.registerFont(fontName, fontPath);
      } catch {
        // ignore faulty font
      }
    }
  } catch {
    // ignore missing fonts dir
  }
};

const safePathInside = (target: string, base: string) => {
  const resolvedTarget = path.resolve(target);
  const resolvedBase = path.resolve(base);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
};

const resolveImagePath = (uri: string): string | null => {
  if (!uri) return null;
  if (uri.startsWith('http://') || uri.startsWith('https://')) {
    return null; // offline: skip remote
  }
  const abs = path.isAbsolute(uri) ? uri : path.join(process.cwd(), uri);
  if (!safePathInside(abs, config.storage.basePath)) {
    return null;
  }
  return abs;
};

type EllipseObject = {
  type: 'ellipse';
  x: number;
  y: number;
  rx: number;
  ry: number;
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  fillOpacity?: number;
  strokeOpacity?: number;
  globalOpacity?: number;
};

type SceneObject =
  | {
      type: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      text?: string;
      fontFamily?: string;
      fontSize?: number;
      fontStyle?: 'normal' | 'bold' | 'italic' | 'bolditalic';
      color?: string;
      strokeColor?: string;
      strokeWidth?: number;
      strokeOpacity?: number;
      fillOpacity?: number;
      globalOpacity?: number;
      x1?: number;
      y1?: number;
      x2?: number;
      y2?: number;
      uri?: string;
      uploadId?: number;
      maxWidth?: number;
      rotation?: number;
      radius?: number;
      align?: 'left' | 'center' | 'right' | 'justify';
      minDpi?: number;
      opacity?: number;
      clipRect?: { x: number; y: number; width: number; height: number };
    }
  | EllipseObject;

type Scene = {
  canvas?: {
    width: number;
    height: number;
    unit?: 'mm' | 'pt';
    bleed?: number;
  };
  objects?: SceneObject[];
};

const renderScene = async (doc: PDFKit.PDFDocument, scene: Scene) => {
  const canvas = scene.canvas || { width: 210, height: 297, unit: 'mm', bleed: 0 };
  const unit = canvas.unit || 'mm';
  const toPt = (v: number) => (unit === 'pt' ? v : mmToPt(v));
  const pageWidth = toPt(canvas.width);
  const pageHeight = toPt(canvas.height);

  doc.addPage({ size: [pageWidth, pageHeight], margin: 0 });
  await loadFonts(doc);

  for (const obj of scene.objects || []) {
    const x = toPt(obj.x || 0);
    const y = toPt(obj.y || 0);
    switch (obj.type) {
      case 'text': {
        if (obj.globalOpacity !== undefined) doc.opacity(obj.globalOpacity);
        if (obj.opacity !== undefined) doc.fillOpacity(obj.opacity);
        const baseFont = obj.fontFamily;
        const style = obj.fontStyle || 'normal';
        const candidates: string[] = [];
        if (baseFont) {
          if (style === 'bolditalic') {
            candidates.push(`${baseFont}-BoldItalic`, `${baseFont}-Bold`, `${baseFont}-Italic`, baseFont);
          } else if (style === 'bold') {
            candidates.push(`${baseFont}-Bold`, baseFont);
          } else if (style === 'italic') {
            candidates.push(`${baseFont}-Italic`, baseFont);
          } else {
            candidates.push(baseFont);
          }
        }
        candidates.push('Helvetica');
        for (const f of candidates) {
          try {
            doc.font(f);
            break;
          } catch {
            // try next
          }
        }
        const size = obj.fontSize || 12;
        doc.fontSize(size);
        if (obj.color) doc.fillColor(obj.color);
        const maxWidth = obj.maxWidth ? toPt(obj.maxWidth) : undefined;
        const rotation = obj.rotation || 0;
        doc.save();
        if (rotation) {
          doc.rotate(rotation, { origin: [x, y] });
        }
        doc.text(obj.text || '', x, y, { width: maxWidth, align: obj.align as any });
        doc.restore();
        break;
      }
      case 'rect': {
        const w = toPt(obj.width || 0);
        const h = toPt(obj.height || 0);
        doc.save();
        if (obj.globalOpacity !== undefined) doc.opacity(obj.globalOpacity);
        if (obj.color) doc.fillColor(obj.color);
        if (obj.strokeColor) doc.strokeColor(obj.strokeColor);
        if (obj.fillOpacity !== undefined) doc.fillOpacity(obj.fillOpacity);
        if (obj.strokeOpacity !== undefined) doc.strokeOpacity(obj.strokeOpacity);
        doc.lineWidth(obj.strokeWidth || 1);
        if (obj.radius && obj.radius > 0) {
          doc.roundedRect(x, y, w, h, obj.radius);
        } else {
          doc.rect(x, y, w, h);
        }
        if (obj.color) {
          if (obj.strokeColor) {
            doc.fillAndStroke();
          } else {
            doc.fill();
          }
        } else {
          doc.stroke();
        }
        doc.restore();
        break;
      }
      case 'line': {
        const x2 = toPt(obj.x2 || 0);
        const y2 = toPt(obj.y2 || 0);
        doc.save();
        if (obj.globalOpacity !== undefined) doc.opacity(obj.globalOpacity);
        if (obj.color) doc.strokeColor(obj.color);
        if (obj.strokeColor) doc.strokeColor(obj.strokeColor);
        if (obj.strokeOpacity !== undefined) doc.strokeOpacity(obj.strokeOpacity);
        doc.lineWidth(obj.strokeWidth || 1);
        doc.moveTo(x, y).lineTo(x2, y2).stroke();
        doc.restore();
        break;
      }
      case 'image': {
        let imgPath = obj.uri ? resolveImagePath(obj.uri) : null;
        let uploadMeta: Awaited<ReturnType<typeof getUpload>> | null = null;
        if (!imgPath && obj.uploadId) {
          uploadMeta = await getUpload(obj.uploadId);
          if (uploadMeta?.uri) {
            imgPath = resolveImagePath(uploadMeta.uri);
          }
        }
        if (!imgPath) break;
        const w = obj.width ? toPt(obj.width) : undefined;
        const h = obj.height ? toPt(obj.height) : undefined;
        // DPI-Check, wenn Upload Pixel-Dimensionen und Zielgröße vorhanden
        if (uploadMeta && uploadMeta.width_px && uploadMeta.height_px && obj.width && obj.height) {
          const targetInchX = mmToInch(obj.width);
          const targetInchY = mmToInch(obj.height);
          const dpiX = uploadMeta.width_px / targetInchX;
          const dpiY = uploadMeta.height_px / targetInchY;
          const minDpi = obj.minDpi || 150;
          if (Math.min(dpiX, dpiY) < minDpi) {
            throw new Error(`image_dpi_too_low (min ${minDpi}, got ${dpiX.toFixed(1)}x${dpiY.toFixed(1)})`);
          }
        }
        try {
          doc.save();
          if (obj.globalOpacity !== undefined) doc.opacity(obj.globalOpacity);
          const rotation = obj.rotation || 0;
          if (rotation) {
            doc.rotate(rotation, { origin: [x, y] });
          }
          if (obj.clipRect) {
            const cx = toPt(obj.clipRect.x);
            const cy = toPt(obj.clipRect.y);
            const cw = toPt(obj.clipRect.width);
            const ch = toPt(obj.clipRect.height);
            doc.rect(cx, cy, cw, ch).clip();
          }
          if (w && h) {
            doc.image(imgPath, x, y, { width: w, height: h });
          } else if (w) {
            doc.image(imgPath, x, y, { width: w });
          } else if (h) {
            doc.image(imgPath, x, y, { height: h });
          } else {
            doc.image(imgPath, x, y);
          }
          doc.restore();
        } catch {
          // skip if image cannot be loaded
        }
        break;
      }
      case 'ellipse': {
        const el = obj as EllipseObject;
        const rx = toPt(el.rx);
        const ry = toPt(el.ry);
        doc.save();
        if (el.globalOpacity !== undefined) doc.opacity(el.globalOpacity);
        if (el.color) doc.fillColor(el.color);
        if (el.strokeColor) doc.strokeColor(el.strokeColor);
        if (el.fillOpacity !== undefined) doc.fillOpacity(el.fillOpacity);
        if (el.strokeOpacity !== undefined) doc.strokeOpacity(el.strokeOpacity);
        doc.lineWidth(el.strokeWidth || 1);
        doc.ellipse(x, y, rx, ry);
        if (el.color) {
          if (el.strokeColor) {
            doc.fillAndStroke();
          } else {
            doc.fill();
          }
        } else {
          doc.stroke();
        }
        doc.restore();
        break;
      }
      default:
        break;
    }
  }
};

// Render-Job Verarbeitung
export const processRenderJob = async (jobId: number) => {
  const job = await getRenderJob(jobId);
  if (!job) return;
  if (job.status !== 'queued' && job.status !== 'processing') return;
  if (job.status === 'queued') {
    await updateRenderJobStatus({ id: jobId, status: 'processing' });
  }

  const currentAttempts = job.attempts || 0;
  const maxAttempts = 3;

  try {
    const renderDir = config.storage.renderDir;
    await ensureDir(renderDir);
    const pdfPath = path.join(renderDir, `job-${jobId}.pdf`);
    const doc = new PDFDocument({ autoFirstPage: false });
    const stream = createWriteStream(pdfPath);
    doc.pipe(stream);

    const version = await getProjectVersionById(job.project_version_id);
    const scene: Scene =
      (version?.scene_json as Scene) || { canvas: { width: 210, height: 297, unit: 'mm' }, objects: [] };

    await renderScene(doc, scene);
    doc.end();
    await new Promise<void>((resolve) => stream.on('finish', () => resolve()));

    await updateRenderJobStatus({ id: jobId, status: 'succeeded', pdfUri: pdfPath, error: null });
    const projectInfo = await getProjectForVersion(job.project_version_id);
    if (projectInfo?.shopware_order_id && projectInfo.shopware_line_item_id) {
      await upsertShopwareMapping({
        shopwareOrderId: projectInfo.shopware_order_id,
        shopwareLineItemId: projectInfo.shopware_line_item_id,
        projectId: projectInfo.project_id,
        pdfUri: pdfPath
      });
      await sendRenderCompleteWebhook({
        orderId: projectInfo.shopware_order_id,
        lineItemId: projectInfo.shopware_line_item_id,
        projectId: projectInfo.project_id,
        renderJobId: jobId,
        pdfUri: pdfPath,
        status: 'succeeded'
      });
    }
  } catch (err: any) {
    const msg = typeof err?.message === 'string' ? err.message.slice(0, 500) : 'render_failed';
    const nextAttempts = currentAttempts + 1;
    if (nextAttempts < maxAttempts) {
      await updateRenderJobStatus({ id: jobId, status: 'queued', pdfUri: null, error: msg, attempts: nextAttempts });
    } else {
      await updateRenderJobStatus({ id: jobId, status: 'failed', pdfUri: null, error: msg, attempts: nextAttempts });
    }
  }
};
