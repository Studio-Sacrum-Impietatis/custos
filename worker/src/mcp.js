import pkg from '../package.json' with { type: 'json' };

export const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26'];
export const SERVER_INFO = { name: 'custos', version: pkg.version };

const AGY_NOTE = 'Call get_usage instead of running agy usage on the computer: on Windows, agy run outside custos can open a terminal window for its own update check.';

export const TOOLS = [
  {
    name: 'get_usage',
    description: 'Latest plan usage per AI tool (percent used and left per limit window, reset time, how old the measurement is, plan label, last model used and the models that share each limit). Read-only. ' + AGY_NOTE,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_history',
    description: 'Hourly usage history for the last N days (1-14), optionally for one source. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', minimum: 1, maximum: 14, default: 1 },
        source: { type: 'string', description: 'Source key, for example claude, codex or agy' },
      },
      additionalProperties: false,
    },
  },
];

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

export async function handleMcp(message, tools) {
  if (Array.isArray(message)) return { status: 400, body: rpcError(null, -32600, 'batch requests are not supported') };
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return { status: 400, body: rpcError(message && message.id, -32600, 'invalid request') };
  }
  const { id, method } = message;
  const params = message.params || {};
  if (id === undefined || id === null) return { status: 202, body: null };

  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0];
      return {
        status: 200,
        body: rpcResult(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: 'Read-only AI plan usage monitor. Call get_usage for the latest numbers. Values are measurements from a collector; check age_sec and stale before relying on them. ' + AGY_NOTE,
        }),
      };
    }
    case 'ping':
      return { status: 200, body: rpcResult(id, {}) };
    case 'tools/list':
      return { status: 200, body: rpcResult(id, { tools: TOOLS }) };
    case 'tools/call': {
      const name = params.name;
      const args = params.arguments || {};
      if (typeof name !== 'string' || !Object.hasOwn(tools, name)) return { status: 200, body: rpcError(id, -32602, 'unknown tool: ' + String(name).slice(0, 64)) };
      try {
        const out = await tools[name](args);
        return {
          status: 200,
          body: rpcResult(id, { content: [{ type: 'text', text: out.text }], structuredContent: out.data, isError: false }),
        };
      } catch (e) {
        return { status: 200, body: rpcResult(id, { content: [{ type: 'text', text: 'error: ' + e.message }], isError: true }) };
      }
    }
    default:
      return { status: 200, body: rpcError(id, -32601, 'method not found') };
  }
}
