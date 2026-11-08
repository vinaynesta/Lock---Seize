-- Roadmap 6.1: post-quantum hybrid vault-key wraps (format v4, docs/sealed-vault-protocol.md §3.4).
-- Each account gains an ML-KEM-768 public key (1184 bytes). Its secret is derived on the device from the
-- account's X25519 secret, so no new secret is stored. The key is set once (by the bundle's creator, or
-- by an older bundle's device on its next unlock) and can never change afterwards, like public_key.
ALTER TABLE user_key_bundles ADD COLUMN pq_public_key BYTEA
    CHECK (pq_public_key IS NULL OR octet_length(pq_public_key) = 1184);

CREATE FUNCTION enforce_pq_public_key_write_once() RETURNS TRIGGER AS $$
BEGIN
    IF OLD.pq_public_key IS NOT NULL AND NEW.pq_public_key IS DISTINCT FROM OLD.pq_public_key THEN
        RAISE EXCEPTION 'LOCK_IMMUTABLE: a key bundle''s post-quantum public key cannot change';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_user_key_bundles_pq_public_key
    BEFORE UPDATE ON user_key_bundles
    FOR EACH ROW EXECUTE FUNCTION enforce_pq_public_key_write_once();
