// End-to-end smoke test against a real Lock API: signs up a throwaway member, creates a memory and an
// assistant token through the normal API, then starts the built MCP server over stdio with a real MCP
// client and calls its tools.
//
//   cd backend && LOCK_STORAGE_TYPE=memory SERVER_PORT=8091 ./mvnw spring-boot:test-run   # embedded DB
//   cd mcp && npm run build && LOCK_API_URL=http://localhost:8091 node scripts/e2e.mjs
//
// Never point this at a server with real data: it creates an account.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const API = process.env.LOCK_API_URL ?? 'http://localhost:8091';

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : undefined;
}

const step = (msg) => console.log(`• ${msg}`);

// 1. A member with a memory, through the app's API.
const email = `e2e-${randomUUID()}@example.com`;
const password = 'correct-horse-battery';
const { accessToken } = await call('POST', '/auth/register', {
  body: { email, password, displayName: 'E2E Ana', birthDate: '1990-01-01' },
});
const vaults = await call('GET', '/vaults', { token: accessToken });
const personal = vaults.find((v) => v.type === 'PERSONAL');
const memory = await call('POST', `/vaults/${personal.id}/memories`, {
  token: accessToken,
  body: { title: 'Lisbon sunset', thought: 'We watched the trams go by.', feeling: 'calm', location: 'Miradouro' },
});
step(`signed up ${email}, memory ${memory.id}`);

// 2. An assistant token for that vault.
const { token } = await call('POST', '/account/assistant-tokens', {
  token: accessToken,
  body: {
    password,
    name: 'E2E assistant',
    scopes: ['lock.vaults.read', 'lock.memories.read', 'lock.drafts.write'],
    vaultIds: [personal.id],
  },
});
assert.ok(token.startsWith('lka_'));
step('created an assistant token');

// 3. The real MCP server over stdio.
const serverPath = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  env: { ...process.env, LOCK_API_URL: API, LOCK_ASSISTANT_TOKEN: token },
  stderr: 'inherit',
});
const client = new Client({ name: 'lock-e2e', version: '1.0.0' }, { capabilities: { elicitation: { form: {} } } });
await client.connect(transport);
const text = (r) => r.content.map((c) => c.text ?? '').join('\n');

const { tools } = await client.listTools();
step(`MCP server lists ${tools.length} tools`);
assert.equal(tools.length, 13);

const listed = await client.callTool({ name: 'list_vaults', arguments: {} });
assert.match(text(listed), new RegExp(personal.id));
step('list_vaults sees the chosen vault');

const read = await client.callTool({ name: 'get_memory', arguments: { memoryId: memory.id } });
assert.match(text(read), /We watched the trams go by/);
step('get_memory reads the memory');

const found = await client.callTool({ name: 'search_memories', arguments: { vaultId: personal.id, query: 'lisbon' } });
assert.match(text(found), /Lisbon sunset/);
step('search_memories finds it');

const draft = await client.callTool({
  name: 'create_draft',
  arguments: { vaultId: personal.id, title: 'Notes from our call', thought: "Grandma's soup recipe" },
});
assert.match(text(draft), /"state": "DRAFT"/);
step('create_draft saved a private draft');

const denied = await client.callTool({ name: 'add_reflection', arguments: { memoryId: memory.id, body: 'x' } });
assert.equal(denied.isError, true);
assert.match(text(denied), /lock\.reflections\.write/);
step('add_reflection without the permission is refused before asking the member');

// 4. Revoking the token cuts the assistant off at once.
const [{ id: tokenId }] = await call('GET', '/account/assistant-tokens', { token: accessToken });
await call('DELETE', `/account/assistant-tokens/${tokenId}`, { token: accessToken });
const afterRevoke = await client.callTool({ name: 'list_vaults', arguments: {} });
assert.equal(afterRevoke.isError, true);
assert.match(text(afterRevoke), /revoked/);
step('after revoking, the assistant gets a clear error');

await client.close();
console.log('\nE2E passed: the Lock MCP server works against a real Lock API.');
