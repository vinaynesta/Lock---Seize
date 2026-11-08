-- Roadmap 6.2: independent timestamps for the proof of preservation. When a memory locks, its content
-- hash is stamped with each configured OpenTimestamps calendar (Bitcoin-anchored) and RFC 3161 time-stamp
-- authority. Only the 32-byte hash leaves the server. A finished proof never changes (trigger below); a
-- row goes PENDING → STAMPED (OpenTimestamps, waiting for Bitcoin) → COMPLETE, or FAILED after retries.
CREATE TABLE memory_timestamps (
    id          UUID PRIMARY KEY,
    memory_id   UUID        NOT NULL REFERENCES memories (id) ON DELETE CASCADE,
    kind        TEXT        NOT NULL CHECK (kind IN ('OTS', 'RFC3161')),
    provider    TEXT        NOT NULL,
    digest      BYTEA       NOT NULL CHECK (octet_length(digest) = 32),
    status      TEXT        NOT NULL CHECK (status IN ('PENDING', 'STAMPED', 'COMPLETE', 'FAILED')),
    proof       BYTEA,
    attempts    INT         NOT NULL DEFAULT 0,
    last_error  TEXT,
    claimed_until TIMESTAMPTZ, -- a job instance is working on it until then (FOR UPDATE SKIP LOCKED claim)
    created_at  TIMESTAMPTZ NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL,
    UNIQUE (memory_id, provider)
);
CREATE INDEX ix_memory_timestamps_work ON memory_timestamps (status, updated_at) WHERE status IN ('PENDING', 'STAMPED');

CREATE FUNCTION enforce_timestamp_final() RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'COMPLETE' THEN
        RAISE EXCEPTION 'LOCK_IMMUTABLE: a completed timestamp proof cannot change';
    END IF;
    IF NEW.digest IS DISTINCT FROM OLD.digest OR NEW.memory_id IS DISTINCT FROM OLD.memory_id THEN
        RAISE EXCEPTION 'LOCK_IMMUTABLE: a timestamp''s subject cannot change';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_memory_timestamps_final
    BEFORE UPDATE ON memory_timestamps
    FOR EACH ROW EXECUTE FUNCTION enforce_timestamp_final();
