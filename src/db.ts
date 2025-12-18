import { createPool, Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { config } from './config';

let pool: Pool | undefined;

export const getPool = (): Pool => {
  if (!pool) {
    pool = createPool({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: config.db.database,
      waitForConnections: true,
      connectionLimit: config.db.connectionLimit,
      queueLimit: 0
    });
  }
  return pool;
};

export const pingDb = async () => {
  const p = getPool();
  await p.query('SELECT 1');
};

export interface TemplateRow extends RowDataPacket {
  id: number;
  name: string;
  width_mm: string;
  height_mm: string;
  bleed_mm: string;
  unit: string;
}

export const listTemplates = async (limit = 50): Promise<TemplateRow[]> => {
  const p = getPool();
  const [rows] = await p.query<TemplateRow[]>(
    'SELECT id, name, width_mm, height_mm, bleed_mm, unit FROM templates ORDER BY id DESC LIMIT ?',
    [limit]
  );
  return rows;
};

export interface ProjectRow extends RowDataPacket {
  id: number;
  template_id: number;
  customer_id: string | null;
  status: string;
  shopware_order_id: string | null;
  shopware_line_item_id: string | null;
  version_current: number | null;
  created_at: Date;
  updated_at: Date;
}

export const createProject = async (params: {
  templateId: number;
  customerId?: string;
  shopwareOrderId?: string;
  shopwareLineItemId?: string;
}): Promise<number> => {
  const p = getPool();
  const [result] = await p.execute<ResultSetHeader>(
    `INSERT INTO projects (template_id, customer_id, status, shopware_order_id, shopware_line_item_id)
     VALUES (?, ?, 'draft', ?, ?)`,
    [params.templateId, params.customerId || null, params.shopwareOrderId || null, params.shopwareLineItemId || null]
  );
  return result.insertId;
};

export const getProject = async (id: number): Promise<ProjectRow | null> => {
  const p = getPool();
  const [rows] = await p.execute<ProjectRow[]>(
    `SELECT id, template_id, customer_id, status, shopware_order_id, shopware_line_item_id, version_current, created_at, updated_at
     FROM projects WHERE id = ?`,
    [id]
  );
  return rows[0] || null;
};

export interface ProjectVersionRow extends RowDataPacket {
  id: number;
  project_id: number;
  version_no: number;
  scene_json: unknown;
  preview_uri: string | null;
  created_by: string | null;
  created_at: Date;
}

export interface RenderJobRow extends RowDataPacket {
  id: number;
  project_version_id: number;
  status: 'queued' | 'processing' | 'succeeded' | 'failed';
  attempts: number;
  pdf_uri: string | null;
  error: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface UploadRow extends RowDataPacket {
  id: number;
  owner_id: string | null;
  uri: string;
  type: 'image' | 'pdf' | 'font' | 'other';
  checksum: string | null;
  width_px: number | null;
  height_px: number | null;
  mime: string | null;
  created_at: Date;
}

export interface ProjectForVersionRow extends RowDataPacket {
  project_id: number;
  shopware_order_id: string | null;
  shopware_line_item_id: string | null;
}

export interface ShopwareMappingRow extends RowDataPacket {
  id: number;
  shopware_order_id: string;
  shopware_line_item_id: string;
  project_id: number;
  pdf_uri: string | null;
  created_at: Date;
}

export const createProjectVersion = async (params: {
  projectId: number;
  sceneJson: unknown;
  previewUri?: string;
  createdBy?: string;
}): Promise<{ id: number; versionNo: number }> => {
  const poolConn = getPool();
  const conn = await poolConn.getConnection();
  try {
    await conn.beginTransaction();

    const [versionRows] = await conn.query<(RowDataPacket & { max_version: number })[]>(
      'SELECT IFNULL(MAX(version_no), 0) as max_version FROM project_versions WHERE project_id = ?',
      [params.projectId]
    );
    const nextVersion = (versionRows[0]?.max_version || 0) + 1;

    const [insertRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO project_versions (project_id, version_no, scene_json, preview_uri, created_by)
       VALUES (?, ?, CAST(? AS JSON), ?, ?)`,
      [
        params.projectId,
        nextVersion,
        JSON.stringify(params.sceneJson ?? {}),
        params.previewUri || null,
        params.createdBy || null
      ]
    );
    const versionId = insertRes.insertId;

    await conn.execute('UPDATE projects SET version_current = ? WHERE id = ?', [versionId, params.projectId]);
    await conn.commit();
    return { id: versionId, versionNo: nextVersion };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
};

export const listProjectVersions = async (projectId: number): Promise<ProjectVersionRow[]> => {
  const p = getPool();
  const [rows] = await p.query<ProjectVersionRow[]>(
    `SELECT id, project_id, version_no, scene_json, preview_uri, created_by, created_at
     FROM project_versions
     WHERE project_id = ?
     ORDER BY version_no DESC`,
    [projectId]
  );
  return rows;
};

export const getProjectVersionByNumber = async (
  projectId: number,
  versionNo: number
): Promise<ProjectVersionRow | null> => {
  const p = getPool();
  const [rows] = await p.execute<ProjectVersionRow[]>(
    `SELECT id, project_id, version_no, scene_json, preview_uri, created_by, created_at
     FROM project_versions
     WHERE project_id = ? AND version_no = ?`,
    [projectId, versionNo]
  );
  return rows[0] || null;
};

export const getProjectVersionById = async (id: number): Promise<ProjectVersionRow | null> => {
  const p = getPool();
  const [rows] = await p.execute<ProjectVersionRow[]>(
    `SELECT id, project_id, version_no, scene_json, preview_uri, created_by, created_at
     FROM project_versions
     WHERE id = ?`,
    [id]
  );
  return rows[0] || null;
};

export const createRenderJob = async (projectVersionId: number): Promise<number> => {
  const p = getPool();
  const [result] = await p.execute<ResultSetHeader>(
    `INSERT INTO render_jobs (project_version_id, status)
     VALUES (?, 'queued')`,
    [projectVersionId]
  );
  return result.insertId;
};

export const getRenderJob = async (id: number): Promise<RenderJobRow | null> => {
  const p = getPool();
  const [rows] = await p.execute<RenderJobRow[]>(
    `SELECT id, project_version_id, status, attempts, pdf_uri, error, created_at, updated_at
     FROM render_jobs
     WHERE id = ?`,
    [id]
  );
  return rows[0] || null;
};

export const updateRenderJobStatus = async (params: {
  id: number;
  status: 'queued' | 'processing' | 'succeeded' | 'failed';
  pdfUri?: string | null;
  error?: string | null;
  attempts?: number;
}): Promise<void> => {
  const p = getPool();
  await p.execute(
    `UPDATE render_jobs
     SET status = ?, pdf_uri = COALESCE(?, pdf_uri), error = ?, attempts = COALESCE(?, attempts), updated_at = NOW()
     WHERE id = ?`,
    [params.status, params.pdfUri ?? null, params.error ?? null, params.attempts ?? null, params.id]
  );
};

export const claimNextRenderJob = async (): Promise<number | null> => {
  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<(RowDataPacket & { id: number })[]>(
      `SELECT id FROM render_jobs WHERE status = 'queued' ORDER BY id ASC LIMIT 1 FOR UPDATE`
    );
    if (!rows.length) {
      await conn.rollback();
      return null;
    }
    const jobId = rows[0].id;
    const [upd] = await conn.execute<ResultSetHeader>(
      `UPDATE render_jobs SET status = 'processing', updated_at = NOW() WHERE id = ? AND status = 'queued'`,
      [jobId]
    );
    if (upd.affectedRows !== 1) {
      await conn.rollback();
      return null;
    }
    await conn.commit();
    return jobId;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
};

export const createUpload = async (params: {
  ownerId?: string;
  uri: string;
  type?: 'image' | 'pdf' | 'font' | 'other';
  checksum?: string | null;
  widthPx?: number | null;
  heightPx?: number | null;
  mime?: string | null;
}): Promise<number> => {
  const p = getPool();
  const [result] = await p.execute<ResultSetHeader>(
    `INSERT INTO uploads (owner_id, uri, type, checksum, width_px, height_px, mime)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.ownerId || null,
      params.uri,
      params.type || 'image',
      params.checksum || null,
      params.widthPx ?? null,
      params.heightPx ?? null,
      params.mime || null
    ]
  );
  return result.insertId;
};

export const getUpload = async (id: number): Promise<UploadRow | null> => {
  const p = getPool();
  const [rows] = await p.execute<UploadRow[]>(
    `SELECT id, owner_id, uri, type, checksum, width_px, height_px, mime, created_at
     FROM uploads WHERE id = ?`,
    [id]
  );
  return rows[0] || null;
};

export const getProjectForVersion = async (projectVersionId: number): Promise<ProjectForVersionRow | null> => {
  const p = getPool();
  const [rows] = await p.execute<ProjectForVersionRow[]>(
    `SELECT p.id AS project_id, p.shopware_order_id, p.shopware_line_item_id
     FROM projects p
     JOIN project_versions pv ON pv.project_id = p.id
     WHERE pv.id = ?`,
    [projectVersionId]
  );
  return rows[0] || null;
};

export const upsertShopwareMapping = async (params: {
  shopwareOrderId: string;
  shopwareLineItemId: string;
  projectId: number;
  pdfUri?: string | null;
}): Promise<void> => {
  const p = getPool();
  await p.execute(
    `INSERT INTO shopware_mappings (shopware_order_id, shopware_line_item_id, project_id, pdf_uri)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE project_id = VALUES(project_id), pdf_uri = VALUES(pdf_uri)`,
    [params.shopwareOrderId, params.shopwareLineItemId, params.projectId, params.pdfUri ?? null]
  );
};

export const getShopwareMapping = async (
  shopwareOrderId: string,
  shopwareLineItemId: string
): Promise<ShopwareMappingRow | null> => {
  const p = getPool();
  const [rows] = await p.execute<ShopwareMappingRow[]>(
    `SELECT id, shopware_order_id, shopware_line_item_id, project_id, pdf_uri, created_at
     FROM shopware_mappings
     WHERE shopware_order_id = ? AND shopware_line_item_id = ?`,
    [shopwareOrderId, shopwareLineItemId]
  );
  return rows[0] || null;
};
