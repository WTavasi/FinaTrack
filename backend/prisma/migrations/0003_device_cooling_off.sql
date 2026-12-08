-- DESIGN.md §5.4: a device that joins an existing account waits 24 hours before it may change
-- security settings. Null for the device that created the account. Recovery (§5.5) will set it
-- too. Must match prisma/schema.prisma.

ALTER TABLE identity.devices ADD COLUMN cooling_off_until timestamptz(3);
