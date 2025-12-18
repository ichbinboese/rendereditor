import express from 'express';
import { config } from './config';
import {
  createProject,
  createProjectVersion,
  getProject,
  listProjectVersions,
  listTemplates,
  pingDb
} from './db';

const app = express();
app.use(express.json({ limit: '5mb' }));

app.get('/health', async (_req, res) => {
  try {
    await pingDb();
    res.json({ status: 'ok', db: 'ok' });
  } catch (err) {
    // Expose minimal detail to avoid leaking credentials
    res.status(503).json({ status: 'degraded', db: 'error', message: 'db unavailable' });
  }
});

app.get('/templates', async (_req, res) => {
  try {
    const templates = await listTemplates();
    res.json({ data: templates });
  } catch (err) {
    res.status(500).json({ error: 'templates_fetch_failed' });
  }
});

app.post('/projects', async (req, res) => {
  const { templateId, customerId, shopwareOrderId, shopwareLineItemId } = req.body ?? {};
  if (!templateId || Number.isNaN(Number(templateId))) {
    return res.status(400).json({ error: 'template_id_required' });
  }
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
});

app.get('/projects/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    return res.status(400).json({ error: 'invalid_project_id' });
  }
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

app.post('/projects/:id/versions', async (req, res) => {
  const projectId = Number(req.params.id);
  if (Number.isNaN(projectId)) {
    return res.status(400).json({ error: 'invalid_project_id' });
  }
  const { sceneJson, previewUri, createdBy } = req.body ?? {};
  if (!sceneJson) {
    return res.status(400).json({ error: 'scene_json_required' });
  }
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
});

app.get('/projects/:id/versions', async (req, res) => {
  const projectId = Number(req.params.id);
  if (Number.isNaN(projectId)) {
    return res.status(400).json({ error: 'invalid_project_id' });
  }
  try {
    const versions = await listProjectVersions(projectId);
    res.json({ data: versions });
  } catch (err) {
    res.status(500).json({ error: 'versions_fetch_failed' });
  }
});

app.use((_req, res) => {
  res.status(404).json({ error: 'not_found' });
});

app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`API listening on port ${config.port}`);
});
