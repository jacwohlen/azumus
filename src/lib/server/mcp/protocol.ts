/**
 * The Model Context Protocol as the MCP server (/mcp, docs/MCP.md) speaks
 * it: JSON-RPC 2.0 over Streamable HTTP, stateless (no session id, no
 * server-sent events), every request answered with one JSON body. Only
 * what a tools-only server needs: initialize, ping, tools/list and
 * tools/call; notifications are accepted and ignored.
 *
 * Written out instead of using @modelcontextprotocol/sdk: the SDK pulls in
 * Express, Hono and a dozen more packages for transports this serverless
 * endpoint does not use, and the part used here is small.
 */

/** Newest first; an unknown version asked for gets the newest */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;

export const SERVER_INFO = { name: 'azumus', title: 'Azumus', version: '1.0.0' };

export const JSON_RPC = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603
} as const;

type JsonRpcId = string | number;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId | null;
  method: string;
  params?: Record<string, unknown>;
}

export type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: JsonRpcId | null; result: unknown }
  | { jsonrpc: '2.0'; id: JsonRpcId | null; error: { code: number; message: string } };

/** A tool's answer: shown to the model as text (JSON), isError when it could not run */
export interface ToolResult {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    title: string;
    readOnlyHint: true;
    destructiveHint: false;
    idempotentHint: true;
    openWorldHint: false;
  };
}

/** What the protocol needs from the tools (src/lib/server/mcp/tools.ts) */
export interface ToolHost {
  list(): ToolDefinition[];
  /** null: no tool of this name */
  call(name: string, args: Record<string, unknown>): Promise<ToolResult> | null;
}

export const INSTRUCTIONS =
  "Azumus is a martial arts club's attendance and administration app. These tools read " +
  "the club's data with the signed-in person's rights: trainings and who attended them, " +
  'members, events and their participants, the training plan (who leads which date) and, ' +
  'for admins, the activity report (Einsätze). They never change anything. Dates are ' +
  'YYYY-MM-DD in Europe/Zurich. Find ids with list_trainings, search_members and ' +
  'list_events first. The data is personal: use it only for what the person asked.';

/** The protocol version to answer an initialize with */
export function negotiateVersion(asked: unknown): string {
  return typeof asked === 'string' && (PROTOCOL_VERSIONS as readonly string[]).includes(asked)
    ? asked
    : PROTOCOL_VERSIONS[0];
}

function isRequestShape(value: unknown): value is JsonRpcRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (v.jsonrpc !== '2.0' || typeof v.method !== 'string') return false;
  if ('id' in v && v.id !== null && typeof v.id !== 'string' && typeof v.id !== 'number') {
    return false;
  }
  if (
    'params' in v &&
    v.params != null &&
    (typeof v.params !== 'object' || Array.isArray(v.params))
  ) {
    return false;
  }
  return true;
}

function error(id: JsonRpcId | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

/**
 * Answers one JSON-RPC message; null for a notification (or a client's
 * response), which gets 202 without a body
 */
export async function handleMessage(
  message: unknown,
  tools: ToolHost
): Promise<JsonRpcResponse | null> {
  if (!isRequestShape(message)) {
    // A response from the client (to a request this server never sends)
    if (message && typeof message === 'object' && 'jsonrpc' in message && !('method' in message)) {
      return null;
    }
    return error(null, JSON_RPC.invalidRequest, 'Not a JSON-RPC 2.0 request');
  }
  const { id, method } = message;
  const params = message.params ?? {};
  if (id === undefined || id === null) return null;

  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiateVersion(params.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS
        }
      };
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: tools.list() } };
    case 'tools/call': {
      const name = params.name;
      const args = params.arguments ?? {};
      if (typeof name !== 'string') {
        return error(id, JSON_RPC.invalidParams, 'tools/call needs the name of a tool');
      }
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        return error(id, JSON_RPC.invalidParams, 'arguments must be an object');
      }
      const run = tools.call(name, args as Record<string, unknown>);
      if (!run) return error(id, JSON_RPC.invalidParams, `Unknown tool: ${name}`);
      try {
        return { jsonrpc: '2.0', id, result: await run };
      } catch (e) {
        console.error(`MCP tool ${name} failed:`, e);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: 'Azumus could not answer just now. Try again later.' }],
            isError: true
          } satisfies ToolResult
        };
      }
    }
    default:
      return error(id, JSON_RPC.methodNotFound, `Method not found: ${method}`);
  }
}
