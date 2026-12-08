-- Selected desktop appearance is separate from derived lesson rewards.
ALTER TABLE learning_state ADD COLUMN selected_pet TEXT NOT NULL DEFAULT 'small'
  CHECK (selected_pet IN ('small','round','large'));
