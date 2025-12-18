-- Basisschema für den Gestaltung-/Render-Service (MySQL 8)
-- Charset und Kollation auf utf8mb4 gestellt

CREATE DATABASE IF NOT EXISTS designeditor
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE designeditor;

CREATE TABLE templates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  width_mm DECIMAL(10,2) NOT NULL,
  height_mm DECIMAL(10,2) NOT NULL,
  bleed_mm DECIMAL(10,2) DEFAULT 0.00,
  unit VARCHAR(16) NOT NULL DEFAULT 'mm',
  background JSON NULL,
  layer_constraints JSON NULL,
  fonts JSON NULL,
  created_by VARCHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE template_assets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  template_id BIGINT UNSIGNED NOT NULL,
  type ENUM('image','font','svg') NOT NULL,
  uri TEXT NOT NULL,
  metadata JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_template_assets_template FOREIGN KEY (template_id)
    REFERENCES templates (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE projects (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  template_id BIGINT UNSIGNED NOT NULL,
  customer_id VARCHAR(64) NULL,
  status ENUM('draft','saved','submitted','rendered','archived') NOT NULL DEFAULT 'draft',
  shopware_order_id VARCHAR(64) NULL,
  shopware_line_item_id VARCHAR(64) NULL,
  version_current BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_projects_template FOREIGN KEY (template_id)
    REFERENCES templates (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_projects_order ON projects (shopware_order_id);
CREATE INDEX idx_projects_line_item ON projects (shopware_line_item_id);

CREATE TABLE project_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  version_no INT UNSIGNED NOT NULL,
  scene_json JSON NOT NULL,
  preview_uri TEXT NULL,
  created_by VARCHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_project_versions_project FOREIGN KEY (project_id)
    REFERENCES projects (id) ON DELETE CASCADE,
  UNIQUE KEY uk_project_versions_project_version (project_id, version_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE render_jobs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_version_id BIGINT UNSIGNED NOT NULL,
  status ENUM('queued','processing','succeeded','failed') NOT NULL DEFAULT 'queued',
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  pdf_uri TEXT NULL,
  error TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_render_jobs_project_version FOREIGN KEY (project_version_id)
    REFERENCES project_versions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_render_jobs_status ON render_jobs (status);

CREATE TABLE uploads (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id VARCHAR(64) NULL,
  uri TEXT NOT NULL,
  type ENUM('image','pdf','font','other') NOT NULL DEFAULT 'image',
  checksum VARCHAR(128) NULL,
  width_px INT NULL,
  height_px INT NULL,
  mime VARCHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE shopware_mappings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shopware_order_id VARCHAR(64) NOT NULL,
  shopware_line_item_id VARCHAR(64) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  pdf_uri TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_shopware_mappings_project FOREIGN KEY (project_id)
    REFERENCES projects (id) ON DELETE CASCADE,
  UNIQUE KEY uk_shopware_order_line (shopware_order_id, shopware_line_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
