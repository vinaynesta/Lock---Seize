#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { LockApi } from './lockApi.js';
import { createServer } from './server.js';

/**
 * The Lock MCP server over stdio (roadmap 12.1–12.2). The MCP client starts it and passes, in the
 * environment:
 *   LOCK_API_URL          e.g. https://api.example.com (default http://localhost:8080)
 *   LOCK_ASSISTANT_TOKEN  from Lock: Settings → Assistants (starts with "lka_")
 * Logs go to stderr only: stdout is the JSON-RPC channel.
 */
const baseUrl = process.env.LOCK_API_URL ?? 'http://localhost:8080';
const token = process.env.LOCK_ASSISTANT_TOKEN ?? '';

if (!token.startsWith('lka_')) {
  console.error('lock-mcp-server: set LOCK_ASSISTANT_TOKEN to an assistant token from Lock (Settings → Assistants).');
  process.exit(1);
}
if (!/^https:\/\//.test(baseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?/.test(baseUrl)) {
  console.error('lock-mcp-server: LOCK_API_URL must use https (plain http is allowed only for localhost).');
  process.exit(1);
}

const api = new LockApi({ baseUrl, token });
const handle = serveStdio(() => createServer(api));
console.error(`lock-mcp-server: serving on stdio for ${baseUrl}`);

process.on('SIGINT', () => {
  void handle.close();
});
