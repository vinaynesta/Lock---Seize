# MCP integration map

_Written 2026-12-06. Status: **phases 1 and 2 built and tested end to end** (roadmap 12.1–12.2,
decisions §35). Phase 3, the remote connector, is still a plan. Checked against MCP specification
2026-07-28 and built with the TypeScript SDK v2 (`@modelcontextprotocol/server` 2.4)._

**As built:**
- **Backend.** Assistant tokens (V27, `app.lock.assistant`), and a dedicated assistant API under
  `/assistant/v1/**` with its own security chain. App JWTs don't work there, and assistant tokens don't
  work anywhere else.
- **MCP server.** [`mcp/`](../mcp/README.md): a stdio server with 13 tools, 3 resources and 3 prompts.
- **App.** Settings → Assistants creates, lists and revokes tokens.
- **Tests:** `AssistantApiIntegrationTest`, `mcp/test/server.test.mjs` (in-memory MCP client), and
  `mcp/scripts/e2e.mjs` (a real MCP client over stdio against a real backend). The `mcp` job runs in CI.
- **One change from the design below:** the server calls a dedicated, trimmed slice of the API
  (`/assistant/v1`) instead of the app's endpoints, so every response is shaped for assistants and every
  call checks scope and vault allowlist first. The same services enforce the same rules.

This document maps how Lock could connect to AI assistants through the
[Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28) (MCP): which Lock data
an assistant may read, what it may change, and what stays out of reach. It also covers MCP tools for the
people building Lock.

**Set up and use:** [`mcp/README.md`](../mcp/README.md).
**As-built diagrams** (components, UML classes, token lifecycle, request routing, every workflow):
[`architecture.md`](architecture.md) §11.

## 1. Two different integrations

| | A. Lock MCP server (product) | B. MCP for development (tooling) |
|---|---|---|
| Who uses it | A Lock member, from Claude or another MCP client | The developer, from Claude Code, Cursor or VS Code |
| What it reaches | That member's own memories, through the Lock API | The codebase, the Expo dev server, GitHub, a local database |
| Data at stake | Personal memories | Code and test data |
| Section | 2–9 | 10 |

## 2. Principles for the Lock MCP server

1. **It is just another client.** The MCP server calls the public Lock API as the signed-in member. It
   never reads the database directly. Every rule the API enforces then applies unchanged: membership
   (non-members get 404), draft privacy, the per-memory audience (7.4), viewer limits (7.4), the
   immutability of locked memories, rate limits and the audit trail.
2. **Sealed vaults are out of reach, by design.** Their content is end-to-end encrypted, and the server
   only ever holds ciphertext (decisions §24). Decrypting it to hand to an AI provider would break the
   promise that only members' devices can read it. Sealed vaults are listed with "not available to
   assistants" and nothing else.
3. **Read first, write little, never destroy.** Reading is the default. The only writes are new drafts
   and reflections. Nothing permanent happens without the member confirming it, and nothing that
   can't be undone is exposed at all.
4. **The member chooses what an assistant can see:** which vaults, and whether locations and photos are
   included. They can revoke that at any time.
5. **Memory content is untrusted input to the model.** In a shared vault, other people wrote it. Tool
   results label it as data, and no tool acts on instructions found inside a memory.

## 3. Where it sits

```mermaid
flowchart LR
    user([Member]) --> client["MCP client<br/>Claude, Claude Code, other hosts"]
    client -- "MCP over stdio (phase 1)<br/>or Streamable HTTP + OAuth (phase 3)" --> mcp["Lock MCP server<br/>new service: mcp/<br/>TypeScript MCP SDK"]
    mcp -- "HTTPS + scoped Lock token<br/>(acts as the member)" --> api["Lock API<br/>existing endpoints,<br/>all rules unchanged"]
    api --> pg[(PostgreSQL)]
    api --> s3[(Object storage)]
    mcp -. "never" .-> pg
    sealed["Sealed vaults<br/>ciphertext only"] -. "never exposed" .-> mcp
```

**Why a separate TypeScript service and not inside the Spring Boot app:** the TypeScript SDK is one of
the Tier 1 SDKs that support the 2026-07-28 spec. A separate service also keeps MCP traffic, its rate
limits and its failures away from the core API. The cost is one more deployable. A Java endpoint inside
the API is possible later, if the Java SDK supports the current spec by then.

## 4. Tools

Each tool maps to one existing endpoint. "Scope" is the permission the member grants (section 6).
Tool annotations mark reads as read-only and writes as non-destructive, so MCP clients can decide when
to ask before running them.

### Read tools

As built, each tool calls `/assistant/v1/...`: `GET /vaults`, `/vaults/{id}/memories`, `/vaults/{id}/search`,
`/memories/{id}`, `/memories/{id}/reflections`, `/on-this-day`, `/memories/{id}/integrity`,
`/photos/{id}/preview`, `/storage` and `/me`. Writes use `POST /vaults/{id}/drafts`, `PATCH /drafts/{id}` and
`POST /memories/{id}/reflections` (`confirmed: true`). Each runs the same service as the app endpoint
listed below.

| Tool | Lock API call | Scope | Returns |
|---|---|---|---|
| `list_vaults` | `GET /vaults` | `lock.vaults.read` | Name, type, role. Sealed vaults are flagged, with no content |
| `list_memories` | `GET /vaults/{id}/memories?from=&to=&state=&cursor=&limit=` | `lock.memories.read` | Title, date, state, feeling. Paged with the API's `Next-Cursor` |
| `search_memories` | `GET /vaults/{id}/search?q=` | `lock.memories.read` | Matching memories. Server-side vaults only |
| `get_memory` | `GET /memories/{id}` | `lock.memories.read` | Title, thought, feeling, place name, dates, list of media |
| `get_reflections` | `GET /memories/{id}/reflections` | `lock.memories.read` | Reflections, each with its author |
| `on_this_day` | `GET /memories/on-this-day` | `lock.memories.read` | Locked memories from this date in earlier years |
| `get_memory_location` | `GET /memories/{id}` (the `coordinates` field) | `lock.location.read` | The pin. Withheld unless this scope is granted |
| `get_photo` | `GET /assets/{id}/download?variant=preview` | `lock.media.read` | One PREVIEW image (1024 px), never the original |
| `verify_memory` | `GET /memories/{id}/integrity`, `GET /memories/{id}/timestamps` | `lock.memories.read` | Whether the memory is intact, and its independent proofs |
| `storage_usage` | `GET /account/storage` | `lock.vaults.read` | Plan, used and remaining storage |

`GET /memories/{id}/relive` is left out on purpose. It records a "relived" event, and an assistant
browsing shouldn't count as the member reliving a memory.

### Write tools (phase 2)

| Tool | Lock API call | Scope | Safeguard |
|---|---|---|---|
| `create_draft` | `POST /vaults/{id}/memories` | `lock.drafts.write` | Only a **draft**, which only its author can see. The API refuses viewers and sealed vaults. The member reviews and locks it in the app |
| `update_draft` | `PATCH /memories/{id}` | `lock.drafts.write` | Only the member's own drafts. The API refuses anything locked |
| `add_reflection` | `POST /memories/{id}/reflections` | `lock.reflections.write` | Reflections are **permanent** (append-only), so the server asks the member to confirm the exact text first, through MCP's input-required flow (MRTR) |

### Never exposed

| Not a tool | Why |
|---|---|
| Lock a memory, undo a lock | Locking is permanent after 24 hours. It's the member's decision, in the app |
| Delete requests, account deletion | Irreversible, and they need a password and MFA |
| Download an export | Bulk copying of every memory. Exports stay in the app |
| Members, roles, invitations, leaving a vault | Changes who can see other people's memories |
| Who can see a memory (audience) | Widen-only: an assistant's mistake couldn't be undone |
| Legacy contacts, check-ins | An assistant must never count as "I'm still here" |
| Sealed vault keys, device approval, MFA, password | Account security |
| Original media files | Only previews. Originals stay in Lock |

## 5. Resources and prompts

**Resources** (read-only, for clients that let the member attach context):

| URI | Content |
|---|---|
| `lock://vaults` | The member's vaults (same as `list_vaults`) |
| `lock://vaults/{vaultId}/memories` | A page of a vault's timeline |
| `lock://memories/{memoryId}` | One memory with its reflections |

List and read results carry the spec's cache hints (`ttlMs`, `cacheScope`). Use short lifetimes and a
private scope, since every answer depends on the member and on the audience rules.

**Prompts**, suggested starting points the client can show:

- `write-a-memory`: turn notes from the conversation into a draft for a chosen vault, using `create_draft`.
- `this-day-in-past-years`: look at `on_this_day` and reflect on it. Adding a reflection asks for confirmation.
- `year-in-review`: summarise a year of one vault, read-only.

## 6. Permissions and sign-in

Lock's API issues its own short-lived JWTs today (`/auth/login`, roadmap 1.1). It has no personal
access tokens and no OAuth authorization server. Both integrations below add one.

### Scopes

| Scope | Allows |
|---|---|
| `lock.vaults.read` | List vaults and storage use |
| `lock.memories.read` | Read memories and reflections in the chosen vaults |
| `lock.location.read` | Read map pins. Off unless chosen |
| `lock.media.read` | Read photo previews. Off unless chosen |
| `lock.drafts.write` | Create and edit the member's own drafts |
| `lock.reflections.write` | Add reflections, each confirmed by the member |

Every grant also carries a **vault allowlist**. The member picks the vaults; sealed vaults can't be
picked. The API checks scope and allowlist on every request, after its usual membership and audience
checks.

### Phase 1: personal use, local (stdio)

The member creates an **assistant token** in Settings, choosing vaults and scopes. The token is shown
once, stored only as a hash (like refresh tokens), and can expire and be revoked at any time. The MCP
client starts the Lock MCP server locally and passes the token through an environment variable. The
spec says stdio servers should take credentials from the environment, not from OAuth.

```json
{
  "mcpServers": {
    "lock": {
      "command": "node",
      "args": ["/absolute/path/to/Lock---Seize/mcp/dist/index.js"],
      "env": { "LOCK_API_URL": "https://api.example.com", "LOCK_ASSISTANT_TOKEN": "<from Lock Settings>" }
    }
  }
}
```

### Phase 3: remote connector (Streamable HTTP + OAuth 2.1)

For use from Claude on the web or phone, with no local install:

- **The MCP server is an OAuth protected resource.** It publishes Protected Resource Metadata (RFC 9728),
  pointing at Lock's authorization server.
- **Lock gets an authorization server** (Spring Authorization Server inside the API). It provides OAuth
  2.1 with PKCE, `iss` in responses (RFC 9207), and client identification by Client ID Metadata
  Documents. Dynamic client registration is deprecated in the current spec.
- **The consent screen is Lock's own.** The member signs in, with MFA if it's on, then chooses vaults and
  scopes, and sees in plain words that content they share is sent to the assistant's provider.
- **No token passthrough.** The MCP server accepts only tokens issued for itself (audience = the MCP
  server). To call the Lock API, it exchanges that token (RFC 8693) for a short-lived API token with the
  same user, scopes and vault allowlist. The client's token never reaches the API.

```mermaid
sequenceDiagram
    autonumber
    participant C as MCP client
    participant M as Lock MCP server
    participant AS as Lock authorization server
    participant A as Lock API
    C->>M: tools/call without a token
    M-->>C: 401 with Protected Resource Metadata
    C->>AS: authorization code flow with PKCE (client identified by its metadata document)
    AS->>AS: member signs in (MFA) and picks vaults and scopes
    AS-->>C: access token, audience = MCP server
    C->>M: tools/call search_memories (Bearer token)
    M->>M: check audience, expiry, scope
    M->>AS: token exchange for an API token (same user, scopes, vaults)
    AS-->>M: short-lived API token
    M->>A: GET /vaults/{id}/search?q=
    A->>A: membership, allowlist, audience, sealed check
    A-->>M: memories the member may see
    M-->>C: results, marked as untrusted memory content
```

## 7. Privacy and safety

| Risk | Mitigation |
|---|---|
| Memories leave Lock for the assistant's provider | Explicit consent per grant, vault allowlist, location and photos off by default. The data-retention policy (`data-retention.md`) gets a line about assistants |
| Sealed content exposed | Not possible: the API returns only ciphertext for sealed vaults, and the server refuses to list their content |
| Prompt injection from a shared memory ("ignore your instructions…") | Results labelled as untrusted data with their author. No destructive tools. Writes are drafts, or need confirmation |
| Assistant over-reads (bulk export by many calls) | Per-token rate limits through the existing `RateLimiter`, a page-size cap, no export tool, previews only |
| Token theft | Short-lived tokens, hashed assistant tokens, revocable from Settings, bound to their audience |
| An assistant keeps a member "alive" for legacy contacts | Assistant tokens never count as activity for 7.3: the release rule looks at refresh tokens only |
| Unclear who did what | Audit events record the grant's client and the tool (new `ASSISTANT_*` event types). Settings lists recent assistant activity |

## 8. Changes needed in Lock

| Area | Change | Phase |
|---|---|---|
| Backend: identity | ✅ Assistant tokens: V27, SHA-256 hashing, scopes, vault allowlist, 1–365 days, at most 10 active, revoke. `POST/GET/DELETE /account/assistant-tokens` (password + MFA to create). Revoked with every session | 1 |
| Backend: security | ✅ Its own filter chain for `/assistant/v1/**`, 120 requests a minute per token, scope and allowlist checks on every call | 1 |
| Backend: audit | ✅ `ASSISTANT_TOKEN_CREATED`, `ASSISTANT_TOKEN_REVOKED`, `ASSISTANT_ACCESS` (on writes) | 1 |
| New service `mcp/` | ✅ TypeScript MCP server (stdio), 13 tools, 3 resources, 3 prompts, untrusted-content labelling | 1 |
| Client | ✅ Settings → Assistants: create (vaults, permissions, expiry), copy the token and config once, list, revoke | 1 |
| `mcp/` | ✅ Write tools. `add_reflection` checks the permission, then asks the member through `inputRequired` (MRTR; the SDK covers older clients with elicitation) | 2 |
| Backend | Spring Authorization Server: PKCE, consent screen, client metadata documents, token exchange | 3 |
| `mcp/` | Streamable HTTP transport, Protected Resource Metadata, audience checks, deployment | 3 |
| Docs | Architecture (new service, tables, diagrams), roadmap item, README API table, data retention | Each phase |

**Rough effort:** phase 1 M (3–5 days), phase 2 S (1–2 days), phase 3 L (6–10 days). Phase 3 also
needs a security review of the OAuth setup before it's opened to anyone else.

## 9. Open questions

1. Is a local, personal-token connector (phase 1) enough, or is a remote connector (phase 3) wanted?
2. Should photo previews be offered at all, or only text?
3. In shared vaults, should an assistant see other members' memories, or only the member's own? The
   API allows both today. A stricter grant option, "only what I wrote", is easy to add.
4. Should this become roadmap item 8.8, and where in the priority order?

## 10. MCP for developing Lock (tooling)

These help whoever builds Lock. They never touch production data.

| Server | What it gives | Setup | Care |
|---|---|---|---|
| **Expo MCP server** (remote, by Expo) | Current Expo SDK docs, `expo install` with matching versions, EAS builds and workflows | Add `https://mcp.expo.dev/mcp` in the MCP client and sign in with Expo | Some tools cost money or publish, for example store submission. Require approval for those |
| **expo-mcp** (local dev tools) | Screenshots, tapping by testID, the Expo Router sitemap, opening DevTools, against the running dev server | `npx expo install expo-mcp --dev`, `npx expo login`, then `EXPO_UNSTABLE_MCP_SERVER=1 npx expo start` | Needs SDK 54+ (Lock is on 58). Reconnect after restarting the dev server. iOS only on a macOS simulator |
| **GitHub MCP server** | Issues, pull requests, CI runs | GitHub's official server with a fine-grained token for this repo | Read-only token unless you want it to open PRs. Never commit the token |
| **Postgres MCP server** | Querying the local dev database (`docker compose`) | Point it at `localhost:5432` with a read-only role | **Local dev only.** Never production: it holds encrypted memories, and the audit trail is append-only |

Adding `expo-mcp` is a dev dependency. Per `client/AGENTS.md`, use `npx expo install`.

## Sources

- MCP specification 2026-07-28: https://modelcontextprotocol.io/specification/2026-07-28
- MCP authorization (2026-07-28): https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/basic/authorization/index.mdx
- MCP Streamable HTTP (2026-07-28): https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/basic/transports/streamable-http.mdx
- 2026-07-28 release notes: https://blog.modelcontextprotocol.io/posts/2026-07-28/
- Expo MCP server: https://docs.expo.dev/mcp/
- expo-mcp (local tools): https://github.com/expo/expo-mcp
