-- Roadmap 7.3: legacy contacts (decisions §34). An owner names up to 5 people and the server-side vaults
-- each may read if the owner stops using Lock. Release rule: no sign-in, token refresh or check-in for
-- 3 check-in intervals (30 days each), then a 30-day waiting period the owner can cancel from any device,
-- then read-only (VIEWER) access. Sealed vaults are never released: the server can't hand over their key.

CREATE TABLE legacy_plans (
    owner_id           UUID        PRIMARY KEY REFERENCES users (id),
    state              VARCHAR(20) NOT NULL CHECK (state IN ('ACTIVE', 'WAITING', 'RELEASED')),
    last_check_in_at   TIMESTAMPTZ NOT NULL,
    waiting_started_at TIMESTAMPTZ,
    waiting_until      TIMESTAMPTZ,
    released_at        TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL,
    updated_at         TIMESTAMPTZ NOT NULL,
    CHECK (state <> 'WAITING' OR (waiting_started_at IS NOT NULL AND waiting_until IS NOT NULL))
);

CREATE TABLE legacy_contacts (
    id         UUID        PRIMARY KEY,
    owner_id   UUID        NOT NULL REFERENCES users (id),
    contact_id UUID        NOT NULL REFERENCES users (id),
    created_at TIMESTAMPTZ NOT NULL,
    UNIQUE (owner_id, contact_id),
    CHECK (owner_id <> contact_id)
);
CREATE INDEX ix_legacy_contacts_contact ON legacy_contacts (contact_id);

CREATE TABLE legacy_contact_vaults (
    contact_row_id UUID NOT NULL REFERENCES legacy_contacts (id) ON DELETE CASCADE,
    vault_id       UUID NOT NULL REFERENCES vaults (id) ON DELETE CASCADE,
    PRIMARY KEY (contact_row_id, vault_id)
);
