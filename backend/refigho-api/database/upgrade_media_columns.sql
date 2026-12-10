-- Refigho sponsor API upgrade for existing MariaDB 10.6 databases.
-- Safe to re-run on MariaDB 10.6+: IF NOT EXISTS prevents duplicate-column errors.
ALTER TABLE sponsor_ads
  ADD COLUMN IF NOT EXISTS mediaType ENUM('image','video') NOT NULL DEFAULT 'image' AFTER imageUrl,
  ADD COLUMN IF NOT EXISTS mediaUrl VARCHAR(1000) NOT NULL DEFAULT '' AFTER mediaType,
  ADD COLUMN IF NOT EXISTS rewarded TINYINT(1) NOT NULL DEFAULT 0 AFTER mediaUrl;
