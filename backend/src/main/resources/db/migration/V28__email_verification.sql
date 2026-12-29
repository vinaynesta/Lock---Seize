-- Roadmap 9.1: email verification (decisions §36). Password reset, invitations and legacy contacts all
-- trust the email address, so it must be confirmed. The emailed token is HMAC(server key, token id),
-- rebuilt by the mail worker: only its SHA-256 is stored, as for password-reset tokens.
ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMPTZ;

-- Accounts created before verification existed are treated as verified, so nobody already using
-- Lock loses password reset or invitations overnight.
UPDATE users SET email_verified_at = created_at WHERE status = 'ACTIVE';

CREATE TABLE email_verification_tokens (
    id         UUID         PRIMARY KEY,
    user_id    UUID         NOT NULL REFERENCES users (id),
    email      VARCHAR(320) NOT NULL, -- the address the link was sent to; it must still be the account's
    token_hash VARCHAR(64)  NOT NULL UNIQUE,
    created_at TIMESTAMPTZ  NOT NULL,
    expires_at TIMESTAMPTZ  NOT NULL,
    used_at    TIMESTAMPTZ
);
CREATE INDEX ix_email_verification_tokens_user ON email_verification_tokens (user_id);
