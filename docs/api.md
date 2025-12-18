# API-Entwurf (REST, MySQL-Backed)

Basis: JSON over HTTPS, Auth via Bearer JWT. Versionierung z.B. mit Prefix `/api/v1`.

## Auth
- `POST /auth/login` → { accessToken, refreshToken }
- `POST /auth/refresh` → { accessToken }

## Auth
- Header: `Authorization: Bearer <token>`.  
- Supported:
  - JWT HS256 mit `JWT_SECRET` (optional `JWT_ISSUER`, `JWT_AUDIENCE`).
  - Fallback Dev-Token `API_TOKEN` (statisch, nur für Entwicklung).

## Templates (implementiert, Auth erforderlich)
- `GET /templates` → Liste der Templates. Auth: Bearer Token.  
  Response-Beispiel:  
  ```json
  {
    "data": [
      {
        "id": 1,
        "name": "A6 Postkarte",
        "width_mm": "105.00",
        "height_mm": "148.00",
        "bleed_mm": "3.00",
        "unit": "mm"
      }
    ]
  }
  ```
- (geplant) `POST /templates`, `GET /templates/{id}`, `PUT /templates/{id}`

## Template-Assets
- `POST /assets/presign` → Presigned URL für direkten Upload zu S3/MinIO.  
  Request: `{ "type": "image", "mime": "image/png", "checksum": "sha256:...", "filename": "logo.png" }`  
  Response: `{ "uploadUrl": "...", "assetUrl": "s3://...", "headers": {...} }`
- `POST /templates/{id}/assets` → Asset registrieren.  
  Request: `{ "type": "image"|"font"|"svg", "uri": "s3://...", "metadata": { "dpi": 300 } }`
- `GET /templates/{id}/assets`

## Projekte (implementiert, Auth erforderlich)
- `POST /projects`  
  Request:  
  ```json
  { "templateId": 1, "customerId": "cust-123", "shopwareOrderId": "SW10001", "shopwareLineItemId": "line-1" }
  ```  
  Response: `201 Created`  
  ```json
  { "id": 123 }
  ```
  Fehler: `400 template_id_required`, `500 project_create_failed`.
- `GET /projects/{id}`  
  Response: `200 OK` mit `data` oder `404 not_found`.  
  ```json
  {
    "data": {
      "id": 123,
      "template_id": 1,
      "customer_id": "cust-123",
      "status": "draft",
      "shopware_order_id": "SW10001",
      "shopware_line_item_id": "line-1",
      "version_current": null,
      "created_at": "2025-12-18T10:33:00.000Z",
      "updated_at": "2025-12-18T10:33:00.000Z"
    }
  }
  ```
- (geplant) `PATCH /projects/{id}` für Status-Updates.

## Versionen (Scene speichern, implementiert, Auth erforderlich)
- `POST /projects/{id}/versions`  
  Request:  
  ```json
  {
    "sceneJson": { "objects": [], "canvas": { "width": 105, "height": 148, "unit": "mm" } },
    "previewUri": "s3://.../preview.png",
    "createdBy": "cust-123"
  }
  ```  
  Response: `201 Created`  
  ```json
  { "id": 456, "versionNo": 1 }
  ```  
  Fehler: `400 invalid_project_id` | `400 scene_json_required` | `500 version_create_failed`.
- `GET /projects/{id}/versions`  
  Response: `200 OK`  
  ```json
  { "data": [ { "id": 456, "project_id": 123, "version_no": 1, "scene_json": {...}, "preview_uri": null, "created_by": "cust-123", "created_at": "..." } ] }
  ```
- `GET /projects/{id}/versions/{versionNo}`  
  Response: `200 OK`  
  ```json
  {
    "data": {
      "id": 456,
      "project_id": 123,
      "version_no": 1,
      "scene_json": { "objects": [], "canvas": { "width": 105, "height": 148, "unit": "mm" } },
      "preview_uri": null,
      "created_by": "cust-123",
      "created_at": "..."
    }
  }
  ```  
  Fehler: `400 invalid_ids` | `404 not_found` | `500 version_fetch_failed`.

## Render-Jobs (implementiert, Auth erforderlich)
- `POST /projects/{projectId}/versions/{versionNo}/render`  
  Wirkung: legt einen Render-Job im Status `queued` an.  
  Response: `202 Accepted`  
  ```json
  { "renderJobId": 789, "status": "queued" }
  ```  
  Fehler: `400 invalid_ids` | `404 version_not_found` | `500 render_job_create_failed`.
- `GET /render-jobs/{id}`  
  Response: `200 OK`  
  ```json
  {
    "data": {
      "id": 789,
      "project_version_id": 456,
      "status": "queued",
      "pdf_uri": null,
      "error": null,
      "created_at": "...",
      "updated_at": "..."
    }
  }
  ```  
  Fehler: `400 invalid_render_job_id` | `404 not_found` | `500 render_job_fetch_failed`.
- `GET /render-jobs/{id}/download`  
  Liefert das PDF, wenn der Job im Status `succeeded` ist.  
  Fehler: `400 invalid_pdf_path` | `404 not_found` (Job) | `409 render_not_ready` | `404 file_missing` | `500 render_download_failed`.

## Fonts (implementiert, Auth erforderlich)
- `GET /fonts` → Liste der verfügbaren Font-Dateien im Fonts-Verzeichnis.  
  Response: `200 OK`  
  ```json
  { "data": [ { "name": "ACD55__F", "file": "ACD55__F.ttf", "url": "/fonts/ACD55__F.ttf" } ] }
  ```  
  Fehler: `500 fonts_fetch_failed`
- `GET /fonts/{file}` → liefert die Font-Datei (ttf/otf/woff/woff2).  
  Fehler: `400 invalid_path` | `404 not_found` | `500 font_fetch_failed`

## Uploads (implementiert, Auth erforderlich, lokal)
- `POST /uploads` (multipart/form-data, Feld `file`)  
  Response: `201 Created`  
  ```json
  {
    "id": 1,
    "uri": "C:\\\\Users\\\\...\\\\storage\\\\uploads\\\\<file>",
    "relativeUri": "storage\\uploads\\<file>",
    "filename": "<file>",
    "mimetype": "image/png",
    "size": 1234
  }
  ```  
  Fehler: `400 file_required` | `415 file_type_not_allowed` | `413 file_too_large` | `400 upload_error` | `500 upload_failed`
  - erlaubte MIME-Typen: image/png, image/jpeg, image/webp, application/pdf, font/ttf, font/otf, font/woff, font/woff2  
  - max. Größe: 10 MB
- `GET /uploads/{id}/download` → liefert die hochgeladene Datei.  
  Fehler: `400 invalid_upload_path` | `404 not_found` | `404 file_missing` | `500 upload_download_failed`

## Shopware (implementiert, Auth erforderlich)
- `POST /shopware/order-created`  
  Request: `{ "orderId": "SW10001", "lineItemId": "line-1", "templateId": 1, "customerId": "cust-123" }`  
  Wirkung: legt ein Projekt mit Shopware-Verknüpfung an und trägt Mapping (ohne PDF) ein.  
  Response: `201 Created` `{ "projectId": 123 }`  
  Fehler: `400 orderId_lineItemId_templateId_required` | `500 shopware_order_create_failed`
- `GET /shopware/orders/{orderId}/line-items/{lineItemId}/pdf`  
  Liefert die PDF aus dem Mapping, wenn vorhanden (`pdf_uri` gesetzt, Datei existiert).  
  Fehler: `404 not_found` | `409 pdf_not_ready` | `400 invalid_pdf_path` | `404 file_missing` | `500 shopware_pdf_fetch_failed`

### Render-Flow (Dev-Simulation, lokal)
- Nach `POST /render` wird ein Simulations-Worker angestoßen:
  - Status geht von `queued` → `processing` → `succeeded`.
  - `pdf_uri` wird auf einen lokalen Pfad gesetzt: z.B. `storage/renderings/job-<id>.pdf`.
  - Es wird ein echtes PDF via pdfkit erzeugt (Platzhalter-Inhalt, A4); Fehler werden aktuell nicht simuliert.

## Render
- `POST /projects/{id}/versions/{versionNo}/render`  
  Response: `202 Accepted` mit `renderJobId`.
- `GET /render-jobs/{id}`  
  Response: `{ "status": "queued|processing|succeeded|failed", "pdfUri": "s3://.../file.pdf", "error": "..." }`

## Shopware-Integration
- Inbound Webhook: `POST /shopware/order-created`  
  Request: `{ "orderId": "SW10001", "lineItems": [{ "id": "line-1", "productNumber": "...", "quantity": 1 }] }`  
  Wirkung: Projekt anlegen/zuordnen, evtl. signierten Editor-Link zurückgeben.
- Download für Shopware: `GET /shopware/orders/{orderId}/pdf` (App-Auth oder signierte URL). Optional mit `lineItemId` Query.
- Outbound Webhook (von diesem Service an Shopware-App): `POST https://shopware-app/.../render-complete`  
  Payload: `{ "orderId": "SW10001", "lineItemId": "line-1", "projectId": 123, "pdfUri": "..." }`  
  Signatur: HMAC Header (z.B. `X-Signature`), Timestamp für Replay-Schutz.

## Uploads
- Direkt-Upload zu S3/MinIO via Presigned URL (siehe `/assets/presign`). Nach erfolgreichem Upload wird in `/uploads` registriert.  
  Request: `{ "ownerId": "cust-123", "uri": "s3://.../file.png", "type": "image", "checksum": "sha256:...", "widthPx": 1200, "heightPx": 800, "mime": "image/png" }`

## Status-Codes & Fehler
- `200` OK, `201` Created, `202` Accepted (Render-Job), `400` Bad Request (Validation), `401/403` Auth, `404` Not Found, `409` Conflict (z.B. Version-Kollision), `422` Validation detailliert.
- Fehler-Body: `{ "error": "string-code", "message": "human readable", "details": {...} }`

## DB-Mapping (MySQL 8)
- Tabellen: `templates`, `template_assets`, `projects`, `project_versions`, `render_jobs`, `uploads`, `shopware_mappings`.  
- Charset/Kollation: `utf8mb4/utf8mb4_unicode_ci`.  
- Foreign Keys: siehe `db/schema.sql`.  
- Indexe: `projects` (order_id, line_item_id), `render_jobs` (status), `shopware_mappings` unique (order_id, line_item_id).

## Health & Ops (implementiert)
- Healthcheck: `GET /health` (DB-Ping).  
- Readiness: prüft DB + S3 + Queue.  
- Migrations: z.B. via Prisma/Flyway gegen MySQL.  
- Seeding/Dev: `db/schema.sql` + `db/seed.sql` (bereits eingespielt in Compose-MySQL).

## Sicherheit
- Auth: JWT HS256 über `JWT_SECRET` (Issuer/Audience optional). Für Dev kann ein statisches `API_TOKEN` gesetzt werden.  
- Upload-Sicherheit: Presigned TTL, Größenlimit, optional Virenscan asynchron.  
- Webhooks: HMAC-Signatur + Timestamp.  
- Mandantentrennung: tenantId in Tokens/DB (nicht modelliert, aber vorgesehen).

## Laufzeit (Dev)
- MySQL: Host-Port `3307` → Container-Port `3306` (Service-Name `mysql`).  
- API: Standard-Port `3000` (änderbar via `PORT`). Auth-Header erforderlich (`Authorization: Bearer <token>`).  
- Storage: lokal unter `STORAGE_PATH` (default `./storage`), Render-Output in `./storage/renderings` oder `RENDER_OUTPUT_DIR`.  
- Fonts-Verzeichnis: `FONTS_PATH` (default `./fonts`). Dateien mit Endung `.ttf/.otf/.woff/.woff2` werden gelistet/serviert.
- Upload-Verzeichnis: `UPLOADS_DIR` (default `./storage/uploads`). Uploads werden dort gespeichert und per ID downloadbar.
- Env-Vars: siehe `.env.example` (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`).  
- Start: `docker compose up -d` → `npm install` → `npm run dev`.
