-- CollegeJobs schema (MariaDB 10.6+ / MySQL 8)

CREATE TABLE IF NOT EXISTS schools (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug          VARCHAR(120) NOT NULL UNIQUE,
  name          VARCHAR(200) NOT NULL,
  city          VARCHAR(120) NULL,
  state         CHAR(2)      NULL,
  website       VARCHAR(255) NULL,
  favicon_url   VARCHAR(500) NULL,
  ats_type      VARCHAR(40)  NOT NULL,          -- peopleadmin | interviewexchange | ...
  feed_url      VARCHAR(500) NOT NULL,
  active        TINYINT(1)   NOT NULL DEFAULT 1,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS jobs (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id        INT UNSIGNED NOT NULL,
  external_id      VARCHAR(255) NOT NULL,       -- id/guid from the source feed
  slug             VARCHAR(255) NOT NULL UNIQUE,
  title            VARCHAR(300) NOT NULL,
  url              VARCHAR(500) NOT NULL,       -- link to the original posting
  description_html MEDIUMTEXT   NULL,           -- sanitized
  location         VARCHAR(200) NULL,
  job_type         VARCHAR(80)  NULL,           -- Full-time / Part-time ...
  category         VARCHAR(120) NULL,           -- Faculty / Staff / Adjunct ...
  salary_min       DECIMAL(12,2) NULL,
  salary_max       DECIMAL(12,2) NULL,
  salary_period    VARCHAR(20)  NULL,           -- hour | year | ...
  posted_at        DATETIME     NULL,
  closes_at        DATETIME     NULL,
  first_seen_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expired_at       DATETIME     NULL,           -- set when it drops out of the feed or closes
  UNIQUE KEY uniq_school_external (school_id, external_id),
  KEY idx_active (expired_at, posted_at),
  CONSTRAINT fk_jobs_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ingest_runs (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id    INT UNSIGNED NOT NULL,
  started_at   DATETIME     NOT NULL,
  finished_at  DATETIME     NULL,
  status       VARCHAR(20)  NOT NULL,           -- ok | empty | error
  items_found  INT UNSIGNED NOT NULL DEFAULT 0,
  created      INT UNSIGNED NOT NULL DEFAULT 0,
  updated      INT UNSIGNED NOT NULL DEFAULT 0,
  expired      INT UNSIGNED NOT NULL DEFAULT 0,
  error        TEXT         NULL,
  KEY idx_school_started (school_id, started_at),
  CONSTRAINT fk_runs_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per alert sent, so the same problems aren't re-sent every run.
CREATE TABLE IF NOT EXISTS health_alerts (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sent_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fingerprint  CHAR(40)     NOT NULL,           -- sha1 of the problem list
  problems     INT UNSIGNED NOT NULL,
  body         TEXT         NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
