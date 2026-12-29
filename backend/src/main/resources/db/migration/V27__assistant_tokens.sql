-- Roadmap 12.1: assistant tokens for AI assistants through MCP (decisions §35, docs/mcp-integration.md).
-- A member creates a token in Settings with scopes and a vault allowlist. Only a SHA-256 of the token is
-- stored. Tokens work only on /assistant/v1/**, never on the rest of the API, and never count as
-- activity for legacy contacts (7.3). Password change, reset and account deletion revoke them.
CREATE TABLE assistant_tokens (
    id           UUID         PRIMARY KEY,
    user_id      UUID         NOT NULL REFERENCES users (id),
    name         VARCHAR(100) NOT NULL,
    token_hash   VARCHAR(64)  NOT NULL UNIQUE,
    scopes       VARCHAR(300) NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL,
    expires_at   TIMESTAMPTZ  NOT NULL,
    last_used_at TIMESTAMPTZ,
    revoked_at   TIMESTAMPTZ
);
CREATE INDEX ix_assistant_tokens_user ON assistant_tokens (user_id);

-- Sealed vaults can never be listed here: their content never reaches the server in plaintext.
CREATE TABLE assistant_token_vaults (
    token_id UUID NOT NULL REFERENCES assistant_tokens (id) ON DELETE CASCADE,
    vault_id UUID NOT NULL REFERENCES vaults (id) ON DELETE CASCADE,
    PRIMARY KEY (token_id, vault_id)
);
