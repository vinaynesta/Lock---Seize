# Data retention

_Written 2026-12-06 for roadmap 6.5 (decisions §32). Not yet reviewed by counsel._

Lock is built to keep memories for a lifetime, so most content has no expiry date. This page lists what
Lock stores, how long it stays, and what removes it. The periods come from `backend/src/main/resources/application.yml`
and the scheduled jobs in [`architecture.md`](architecture.md) §6.

## Who can have an account

Adults only (18 and over). Sign-up checks a date of birth and keeps only the time the check passed
(`users.adult_confirmed_at`). **The date of birth is never stored**, on the server or on the device.
Children can appear in memories that adults capture. Lock has no child accounts, and the app doesn't
try to identify anyone in photos.

## What is kept, and for how long

| Data | Kept | Removed by |
|---|---|---|
| Account (email, name, password hash) | Until the account is deleted | Account deletion, after a 30-day grace period. The row is then anonymised, not deleted, so shared memories keep a valid author (Policy C, decisions §14) |
| Locked memories, their media and reflections | Permanently | A deletion request, carried out after 30 days. In a shared vault, a memory stays for the others when its author leaves |
| Drafts | Until discarded or locked | Discarding the draft (bytes deleted at once) |
| Uploads never completed | 24 hours | The upload-expiry job |
| Map pin of a memory | As long as the memory | The same as the memory. Stored encrypted |
| Photo location (EXIF GPS) | Not kept | Removed from JPEG files on the device before upload (roadmap 7.2). Other formats keep their embedded data |
| Voice memory transcript | Only if the person adds it to the memory's text | Made on the device. Never sent anywhere on its own |
| Vault exports (ZIP) | 7 days | Export housekeeping, plus an 8-day bucket rule as a backstop |
| Sessions (refresh tokens) | 30 days from last use | Expiry, sign-out, password change or reset |
| Password-reset links | 30 minutes | Expiry. Only the newest link works |
| Email confirmation links | 48 hours, then removed a day later | Expiry or use. Only the newest link works, and only a hash is stored |
| Device-approval requests (sealed vaults) | 10 minutes | Expiry |
| Rate-limit counters | 2 hours | The sweep job |
| Push tokens and queued notifications | Until the device signs out or the account is deleted | Sign-out, account deletion |
| Legacy contacts and check-ins | Until the owner removes them or deletes the account | The owner. Check-in times are kept only for the release rule (roadmap 7.3) |
| Assistant tokens (MCP) | Until they expire (at most 1 year) or are revoked. Only a hash is stored | Revoke in Settings. Password change or reset and account deletion revoke all. What an assistant reads is sent to that assistant's provider, under the member's own agreement with them |
| Audit trail | Permanently, append-only | Never edited. Holds ids and event types, no content |
| Timestamp proofs | As long as the memory | Hold only the content hash, never content |

## What Lock never does

- Sell data, or share it with advertisers. The app has no advertising or analytics SDKs.
- Read a sealed vault. Its keys never reach the server.
- Run face recognition. Any future face feature (roadmap 8.3) is off unless the vault owner turns it on.

## Requests

To delete a memory or the whole account, use the app. Both take effect after a 30-day grace period
that can be cancelled. Data exports are available from each vault at any time.
