CREATE TABLE IF NOT EXISTS myworks_hwaseong_interest (
  planned_date DATE NOT NULL,
  myworks_id VARBINARY(191) NOT NULL,
  user_idx BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (planned_date, myworks_id, user_idx),
  KEY myworks_interest_by_user (planned_date, user_idx)
) ENGINE=InnoDB;
