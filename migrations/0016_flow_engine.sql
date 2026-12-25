-- Which version of the posting engine a flow runs, so an older one can be found and updated.
ALTER TABLE automations ADD COLUMN engine TEXT;
