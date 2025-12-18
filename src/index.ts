import express from 'express';
import path from 'path';
import fs from 'fs/promises';
import multer from 'multer';
import { config } from './config';
import {
  createProject,
  createProjectVersion,
  createRenderJob,
  createUpload,
  getProject,
  getProjectVersionByNumber,
  getRenderJob,
  getShopwareMapping,
  getUpload,
  listProjectVersions,
  listTemplates,
  pingDb,
  upsertShopwareMapping
} from './db';
import { requireAuth, verifyHmac } from './middleware/auth';
import { requireBodyField, requireNumberParam, validate } from './middleware/validate';
import { processRenderJob } from './render-simulator';
import { getFontFilePath, listFonts } from './fonts';
import { rawBodyBuffer } from './middleware/rawBody';

const app = express();
app.use(express.json({ limit: '5mb' }));

const isPathInsideBase = (target: string, base: string) => {
  const resolvedTarget = path.resolve(target);
  const resolvedBase = path.resolve(base);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
};

const ensureDir = async (dir: string) => {
  await fs.mkdir(dir, { recursive: true });
};

const allowedMimeToType: Record<string, 'image' | 'pdf' | 'font' | 'other'> = {
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
  'application/pdf': 'pdf',
  'font/ttf': 'font',
  'font/otf': 'font',
  'font/woff': 'font',
  'font/woff2': 'font'
};

const fileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
  if (allowedMimeToType[file.mimetype]) {
    cb(null, true);
  } else {
    const err = new multer.MulterError('LIMIT_UNEXPECTED_FILE');
    (err as any).reason = 'file_type_not_allowed';
    cb(err);
  }
};

const uploadStorage = multer.diskStorage({
  destination: async (_req, _file, cb) => {
    try {
      await ensureDir(config.storage.uploadsDir);
      cb(null, config.storage.uploadsDir);
    } catch (err) {
      cb(err as Error, config.storage.uploadsDir);
    }
  },
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const unique = `${Date.now()}_${Math.round(Math.random() * 1e6)}_${safeName}`;
    cb(null, unique);
  }
});

const upload = multer({
  storage: uploadStorage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10 MB
  }
});

app.get('/health', async (_req, res) => {
  try {
    await pingDb();
    res.json({ status: 'ok', db: 'ok' });
  } catch (err) {
    // Expose minimal detail to avoid leaking credentials
    res.status(503).json({ status: 'degraded', db: 'error', message: 'db unavailable' });
  }
});

app.get('/templates', requireAuth, async (_req, res) => {
  try {
    const templates = await listTemplates();
    res.json({ data: templates });
  } catch (err) {
    res.status(500).json({ error: 'templates_fetch_failed' });
  }
});

app.post(
  '/projects',
  requireAuth,
  validate(requireBodyField('templateId')),
  async (req, res) => {
    const { templateId, customerId, shopwareOrderId, shopwareLineItemId } = req.body ?? {};
    try {
      const id = await createProject({
        templateId: Number(templateId),
        customerId,
        shopwareOrderId,
        shopwareLineItemId
      });
      res.status(201).json({ id });
    } catch (err) {
      res.status(500).json({ error: 'project_create_failed' });
    }
  }
);

app.get('/projects/:id', requireAuth, validate(requireNumberParam('id')), async (req, res) => {
  const id = Number(req.params.id);
  try {
    const project = await getProject(id);
    if (!project) {
      return res.status(404).json({ error: 'not_found' });
    }
    res.json({ data: project });
  } catch (err) {
    res.status(500).json({ error: 'project_fetch_failed' });
  }
});

app.post(
  '/projects/:id/versions',
  requireAuth,
  validate(requireNumberParam('id'), requireBodyField('sceneJson')),
  async (req, res) => {
    const projectId = Number(req.params.id);
    const { sceneJson, previewUri, createdBy } = req.body ?? {};
    try {
      const { id, versionNo } = await createProjectVersion({
        projectId,
        sceneJson,
        previewUri,
        createdBy
      });
      res.status(201).json({ id, versionNo });
    } catch (err) {
      res.status(500).json({ error: 'version_create_failed' });
    }
  }
);

app.get('/projects/:id/versions', requireAuth, validate(requireNumberParam('id')), async (req, res) => {
  const projectId = Number(req.params.id);
  try {
    const versions = await listProjectVersions(projectId);
    res.json({ data: versions });
  } catch (err) {
    res.status(500).json({ error: 'versions_fetch_failed' });
  }
});

app.get(
  '/projects/:projectId/versions/:versionNo',
  requireAuth,
  validate(requireNumberParam('projectId'), requireNumberParam('versionNo')),
  async (req, res) => {
    const projectId = Number(req.params.projectId);
    const versionNo = Number(req.params.versionNo);
    try {
      const version = await getProjectVersionByNumber(projectId, versionNo);
      if (!version) {
        return res.status(404).json({ error: 'not_found' });
      }
      res.json({ data: version });
    } catch (err) {
      res.status(500).json({ error: 'version_fetch_failed' });
    }
  }
);

app.post(
  '/projects/:projectId/versions/:versionNo/render',
  requireAuth,
  validate(requireNumberParam('projectId'), requireNumberParam('versionNo')),
  async (req, res) => {
    const projectId = Number(req.params.projectId);
    const versionNo = Number(req.params.versionNo);
    try {
      const version = await getProjectVersionByNumber(projectId, versionNo);
      if (!version) {
        return res.status(404).json({ error: 'version_not_found' });
      }
      const renderJobId = await createRenderJob(version.id);
      // Fire-and-forget Simulation: in real life this goes to a queue/worker
      processRenderJob(renderJobId).catch(() => undefined);
      res.status(202).json({ renderJobId, status: 'queued' });
    } catch (err) {
      res.status(500).json({ error: 'render_job_create_failed' });
    }
  }
);

app.get('/render-jobs/:id', requireAuth, validate(requireNumberParam('id')), async (req, res) => {
  const id = Number(req.params.id);
  try {
    const job = await getRenderJob(id);
    if (!job) {
      return res.status(404).json({ error: 'not_found' });
    }
    res.json({ data: job });
  } catch (err) {
    res.status(500).json({ error: 'render_job_fetch_failed' });
  }
});

app.get('/render-jobs/:id/download', requireAuth, validate(requireNumberParam('id')), async (req, res) => {
  const id = Number(req.params.id);
  try {
    const job = await getRenderJob(id);
    if (!job) {
      return res.status(404).json({ error: 'not_found' });
    }
    if (job.status !== 'succeeded' || !job.pdf_uri) {
      return res.status(409).json({ error: 'render_not_ready' });
    }
    const pdfPath = path.resolve(job.pdf_uri);
    const base = config.storage.basePath;
    if (!isPathInsideBase(pdfPath, base)) {
      return res.status(400).json({ error: 'invalid_pdf_path' });
    }
    try {
      await fs.access(pdfPath);
    } catch {
      return res.status(404).json({ error: 'file_missing' });
    }
    return res.sendFile(pdfPath);
  } catch (err) {
    res.status(500).json({ error: 'render_download_failed' });
  }
});

app.get('/fonts', requireAuth, async (_req, res) => {
  try {
    const fonts = await listFonts();
    res.json({ data: fonts });
  } catch (err) {
    res.status(500).json({ error: 'fonts_fetch_failed' });
  }
});

app.get('/fonts/:file', requireAuth, async (req, res) => {
  const file = req.params.file;
  try {
    const fullPath = getFontFilePath(file);
    try {
      await fs.access(fullPath);
    } catch {
      return res.status(404).json({ error: 'not_found' });
    }
    return res.sendFile(fullPath);
  } catch (err: any) {
    if (err?.message === 'invalid_path') {
      return res.status(400).json({ error: 'invalid_path' });
    }
    res.status(500).json({ error: 'font_fetch_failed' });
  }
});

app.post('/uploads', requireAuth, upload.single('file'), async (req, res) => {
  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: 'file_required' });
  }
  try {
    const relPath = path.relative(process.cwd(), file.path);
    const derivedType = allowedMimeToType[file.mimetype] || 'other';
    const id = await createUpload({
      ownerId: (req as any).user?.sub || (req as any).user?.token,
      uri: file.path,
      type: derivedType,
      checksum: null,
      widthPx: null,
      heightPx: null,
      mime: file.mimetype
    });
    res.status(201).json({
      id,
      uri: file.path,
      relativeUri: relPath,
      filename: file.filename,
      mimetype: file.mimetype,
      size: file.size
    });
  } catch (err) {
    res.status(500).json({ error: 'upload_failed' });
  }
});

app.get('/uploads/:id/download', requireAuth, validate(requireNumberParam('id')), async (req, res) => {
  const id = Number(req.params.id);
  try {
    const uploadRow = await getUpload(id);
    if (!uploadRow) {
      return res.status(404).json({ error: 'not_found' });
    }
    const filePath = path.resolve(uploadRow.uri);
    const base = config.storage.basePath;
    if (!isPathInsideBase(filePath, base)) {
      return res.status(400).json({ error: 'invalid_upload_path' });
    }
    try {
      await fs.access(filePath);
    } catch {
      return res.status(404).json({ error: 'file_missing' });
    }
    res.sendFile(filePath);
  } catch (err) {
    res.status(500).json({ error: 'upload_download_failed' });
  }
});

// Shopware Webhook (vereinfachter Entwurf): legt Projekt an und Mapping (ohne Render)
app.post('/shopware/order-created', rawBodyBuffer, requireAuth, verifyHmac, async (req, res) => {
  const { orderId, lineItemId, templateId, customerId } = req.body ?? {};
  if (!orderId || !lineItemId || !templateId || Number.isNaN(Number(templateId))) {
    return res.status(400).json({ error: 'orderId_lineItemId_templateId_required' });
  }
  try {
    const projectId = await createProject({
      templateId: Number(templateId),
      customerId,
      shopwareOrderId: orderId,
      shopwareLineItemId: lineItemId
    });
    await upsertShopwareMapping({
      shopwareOrderId: orderId,
      shopwareLineItemId: lineItemId,
      projectId,
      pdfUri: null
    });
    res.status(201).json({ projectId });
  } catch (err) {
    res.status(500).json({ error: 'shopware_order_create_failed' });
  }
});

// Shopware Download-Link aus Mapping/PDF
app.get('/shopware/orders/:orderId/line-items/:lineItemId/pdf', requireAuth, async (req, res) => {
  const { orderId, lineItemId } = req.params;
  try {
    const mapping = await getShopwareMapping(orderId, lineItemId);
    if (!mapping) {
      return res.status(404).json({ error: 'not_found' });
    }
    if (!mapping.pdf_uri) {
      return res.status(409).json({ error: 'pdf_not_ready' });
    }
    const pdfPath = path.resolve(mapping.pdf_uri);
    const base = config.storage.basePath;
    if (!isPathInsideBase(pdfPath, base)) {
      return res.status(400).json({ error: 'invalid_pdf_path' });
    }
    try {
      await fs.access(pdfPath);
    } catch {
      return res.status(404).json({ error: 'file_missing' });
    }
    return res.sendFile(pdfPath);
  } catch (err) {
    res.status(500).json({ error: 'shopware_pdf_fetch_failed' });
  }
});

// Multer error handler
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    if ((err as any).reason === 'file_type_not_allowed') {
      return res.status(415).json({ error: 'file_type_not_allowed' });
    }
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'file_too_large' });
    }
    return res.status(400).json({ error: 'upload_error', details: err.code });
  }
  return res.status(500).json({ error: 'internal_error' });
});

app.use((_req, res) => {
  res.status(404).json({ error: 'not_found' });
});

app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`API listening on port ${config.port}`);
});
