-- Roadmap 7.4: vault roles and per-memory audience (decisions §33).
--
-- Roles: OWNER, MEMBER (shown as "contributor": adds memories) and VIEWER (reads and reflects only).
ALTER TABLE vault_members DROP CONSTRAINT vault_members_role_check;
ALTER TABLE vault_members ADD CONSTRAINT vault_members_role_check CHECK (role IN ('OWNER', 'MEMBER', 'VIEWER'));

-- Audience: EVERYONE in the vault, or only SELECTED members (listed in memory_audience) plus the creator.
-- Server-side vaults only for now: a sealed vault's members all hold the key.
ALTER TABLE memories ADD COLUMN audience VARCHAR(20) NOT NULL DEFAULT 'EVERYONE'
    CHECK (audience IN ('EVERYONE', 'SELECTED'));

CREATE TABLE memory_audience (
    memory_id UUID        NOT NULL REFERENCES memories (id) ON DELETE CASCADE,
    user_id   UUID        NOT NULL REFERENCES users (id),
    added_at  TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (memory_id, user_id)
);
CREATE INDEX ix_memory_audience_user ON memory_audience (user_id);

-- Once a memory has left DRAFT, its audience may widen but never narrow, so history stays honest:
-- no one who was shown a memory can be quietly removed from it. Purges (admin_purge) still work.
CREATE FUNCTION enforce_audience_widen_only() RETURNS TRIGGER AS $$
DECLARE
    memory_state VARCHAR(20);
BEGIN
    IF lock_admin_purge_enabled() THEN
        RETURN coalesce(NEW, OLD);
    END IF;

    IF TG_TABLE_NAME = 'memories' THEN
        IF OLD.state <> 'DRAFT' AND OLD.audience = 'EVERYONE' AND NEW.audience <> 'EVERYONE' THEN
            RAISE EXCEPTION 'LOCK_IMMUTABLE: audience of % memory % can widen but not narrow', OLD.state, OLD.id;
        END IF;
        RETURN NEW;
    END IF;

    -- memory_audience: removing someone narrows the audience.
    SELECT state INTO memory_state FROM memories WHERE id = OLD.memory_id;
    IF memory_state IS NOT NULL AND memory_state <> 'DRAFT' THEN
        RAISE EXCEPTION 'LOCK_IMMUTABLE: audience of % memory % can widen but not narrow', memory_state, OLD.memory_id;
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_memories_audience_widen_only
    BEFORE UPDATE OF audience ON memories
    FOR EACH ROW EXECUTE FUNCTION enforce_audience_widen_only();

CREATE TRIGGER trg_memory_audience_widen_only
    BEFORE DELETE ON memory_audience
    FOR EACH ROW EXECUTE FUNCTION enforce_audience_widen_only();
