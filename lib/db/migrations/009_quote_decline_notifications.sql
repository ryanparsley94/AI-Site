ALTER TABLE quotes ADD COLUMN IF NOT EXISTS response_action text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS response_reason text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS response_revision integer;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS response_history jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS response_notification_status text NOT NULL DEFAULT 'not_sent';
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS response_notification_error text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS response_notification_recipient text;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS response_notification_sent_at timestamptz;
