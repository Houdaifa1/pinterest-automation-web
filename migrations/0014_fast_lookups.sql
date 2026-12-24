-- The site looks at these rows every minute. Without an index it read every past
-- post of an automation each time and used up the daily limit of the database.
CREATE INDEX schedule_jobs_state ON schedule_jobs(automation_id,status,planned_at);
CREATE INDEX schedule_jobs_time ON schedule_jobs(automation_id,planned_at);
CREATE INDEX schedule_jobs_day ON schedule_jobs(automation_id,local_day,planned_at);
