CREATE TABLE IF NOT EXISTS myworks_hwaseong_assignment (
  planned_date DATE NOT NULL,
  myworks_id VARBINARY(191) NOT NULL,
  worker_user_idx BIGINT UNSIGNED NOT NULL,
  updated_by BIGINT UNSIGNED NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (planned_date, myworks_id)
) ENGINE=InnoDB;
