-- Small previews of pins that wait in the queue. Posted pins use Pinterest's own picture.
CREATE TABLE pin_pictures (
 automation_id TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
 account_id TEXT NOT NULL,
 pin_id TEXT NOT NULL,
 media TEXT NOT NULL,
 type TEXT NOT NULL,
 bytes INTEGER NOT NULL,
 content BLOB NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(automation_id,account_id,pin_id)
);
