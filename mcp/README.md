# Lock MCP server

Lets an AI assistant, such as Claude, read the vaults a Lock member chose and help them write drafts,
through the [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28)
(spec 2026-07-28, TypeScript SDK v2). Design and safety rules: [`../docs/mcp-integration.md`](../docs/mcp-integration.md).
Architecture and UML diagrams: [`../docs/architecture.md`](../docs/architecture.md) §11.

It runs on the member's own computer over stdio and talks to Lock's assistant API (`/assistant/v1`)
with an **assistant token**. Lock checks the token's permissions and vault list on every call, and its
usual rules still apply: drafts stay private, "who can see this" is respected, and locked memories never
change. Sealed vaults are never available.

## Set up

1. **Build it** (Node 22.13 or later):
   ```bash
   cd mcp
   npm ci
   npm run build
   ```
2. **Create a token** in the Lock app: Settings → Assistants. Choose the vaults and permissions, and
   enter your password. Copy the token (it starts with `lka_`): it's shown only once.
3. **Add it to your MCP client.** For example, Claude Desktop's `claude_desktop_config.json`, or a
   project's `.mcp.json` in Claude Code:
   ```json
   {
     "mcpServers": {
       "lock": {
         "command": "node",
         "args": ["/absolute/path/to/Lock---Seize/mcp/dist/index.js"],
         "env": {
           "LOCK_API_URL": "https://your-lock-api.example.com",
           "LOCK_ASSISTANT_TOKEN": "lka_…"
         }
       }
     }
   }
   ```
   Claude Code can also add it with
   `claude mcp add lock --env LOCK_API_URL=… --env LOCK_ASSISTANT_TOKEN=lka_… -- node /absolute/path/to/mcp/dist/index.js`.
   Keep the token out of git: it's as good as a read-only key to those vaults.

`LOCK_API_URL` must use `https`. Plain `http` is allowed only for `localhost`, `127.0.0.1` and
`10.0.2.2`. It defaults to `http://localhost:8080`.

## What the assistant can do

| Tool | Does | Permission |
|---|---|---|
| `list_vaults` | The vaults shared with it | always |
| `list_memories`, `search_memories`, `get_memory`, `get_reflections`, `on_this_day`, `verify_memory` | Read memories | always |
| `storage_usage` | Plan and storage left | always |
| `get_memory_location` | A memory's map pin | Map pins |
| `get_photo` | A 1024 px photo preview (never the original) | Photos |
| `create_draft`, `update_draft` | Private drafts you review and lock in the app | Write drafts |
| `add_reflection` | A permanent reflection. **You confirm the exact text first** | Add reflections |

Resources: `lock://vaults`, `lock://vaults/{vaultId}/memories`, `lock://memories/{memoryId}`.
Prompts: `write-a-memory`, `this-day-in-past-years`, `year-in-review`.

It can't lock, delete, export or share anything, change who can see a memory, manage members, or touch
legacy contacts or account security. Using an assistant never counts as "I'm still here" for legacy
contacts.

## Revoke

Settings → Assistants → Revoke stops a token at once. Changing or resetting your password, or deleting
your account, revokes every assistant token.

## Develop

```bash
npm test                 # builds, then drives the server through an in-memory MCP client (fake Lock API)
npm run typecheck
```

End-to-end against a real API (creates a throwaway account, so **never against real data**):

```bash
cd backend && LOCK_STORAGE_TYPE=memory SERVER_PORT=8091 ./mvnw spring-boot:test-run   # embedded database
cd mcp && npm run build && LOCK_API_URL=http://localhost:8091 node scripts/e2e.mjs
```

Debug interactively with the MCP Inspector: `npx @modelcontextprotocol/inspector node dist/index.js`
(set the two environment variables first).
