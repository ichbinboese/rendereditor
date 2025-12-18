USE designeditor;

-- Beispiel-Template
INSERT INTO templates (
  name, width_mm, height_mm, bleed_mm, unit,
  background, layer_constraints, fonts, created_by
) VALUES (
  'A6 Postkarte', 105.00, 148.00, 3.00, 'mm',
  JSON_OBJECT('color', '#ffffff'),
  JSON_OBJECT('safe_area_mm', JSON_OBJECT('top', 5, 'right', 5, 'bottom', 5, 'left', 5)),
  JSON_ARRAY('Inter', 'Montserrat'),
  'seed'
);

SET @template_id := LAST_INSERT_ID();

INSERT INTO template_assets (template_id, type, uri, metadata) VALUES
(@template_id, 'image', 's3://bucket/templates/a6/background.jpg', JSON_OBJECT('dpi', 300)),
(@template_id, 'font', 's3://bucket/fonts/montserrat.woff2', JSON_OBJECT('style', 'regular'));

-- Beispiel-Projekt
INSERT INTO projects (
  template_id, customer_id, status, shopware_order_id, shopware_line_item_id, created_at
) VALUES (
  @template_id, 'customer-123', 'saved', 'SW10001', 'line-1', NOW()
);

SET @project_id := LAST_INSERT_ID();

-- Erste Version mit minimaler Scene
INSERT INTO project_versions (
  project_id, version_no, scene_json, preview_uri, created_by
) VALUES (
  @project_id,
  1,
  JSON_OBJECT(
    'objects', JSON_ARRAY(
      JSON_OBJECT(
        'type', 'text',
        'text', 'Hallo Welt',
        'x', 20,
        'y', 20,
        'fontFamily', 'Montserrat',
        'fontSize', 18
      )
    ),
    'canvas', JSON_OBJECT('width', 105, 'height', 148, 'unit', 'mm')
  ),
  NULL,
  'seed'
);

SET @version_id := LAST_INSERT_ID();

UPDATE projects SET version_current = @version_id WHERE id = @project_id;

-- Beispiel-Render-Job/PDF
INSERT INTO render_jobs (project_version_id, status, pdf_uri, created_at)
VALUES (@version_id, 'succeeded', 's3://bucket/renderings/sample.pdf', NOW());

-- Beispiel-Upload-Asset (Benutzer-Upload)
INSERT INTO uploads (owner_id, uri, type, checksum, width_px, height_px, mime)
VALUES ('customer-123', 's3://bucket/uploads/customer-123/logo.png', 'image', 'abc123', 1200, 800, 'image/png');

-- Mapping zu Shopware
INSERT INTO shopware_mappings (shopware_order_id, shopware_line_item_id, project_id, pdf_uri)
VALUES ('SW10001', 'line-1', @project_id, 's3://bucket/renderings/sample.pdf');
