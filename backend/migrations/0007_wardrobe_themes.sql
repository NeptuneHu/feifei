ALTER TABLE learning_state RENAME COLUMN selected_pet TO legacy_selected_pet;
ALTER TABLE learning_state ADD COLUMN selected_pet TEXT NOT NULL DEFAULT 'small'
  CHECK (selected_pet IN ('small','round','large','flower','orange','lion'));
UPDATE learning_state SET selected_pet = legacy_selected_pet;
ALTER TABLE learning_state DROP COLUMN legacy_selected_pet;
