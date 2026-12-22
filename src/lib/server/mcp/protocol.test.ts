import { describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSIONS, handleMessage, negotiateVersion, type ToolHost } from './protocol';

const host: ToolHost = {
  list: () => [
    {
      name: 'echo',
      title: 'Echo',
      description: 'Echoes',
      inputSchema: { type: 'object' },
      annotations: {
        title: 'Echo',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    }
  ],
  call: (name, args) => {
    if (name === 'echo')
      return Promise.resolve({ content: [{ type: 'text', text: JSON.stringify(args) }] });
    if (name === 'boom') return Promise.reject(new Error('database down'));
    return null;
  }
};

const request = (method: string, params?: Record<string, unknown>, id: number | null = 1) => ({
  jsonrpc: '2.0',
  ...(id == null ? {} : { id }),
  method,
  ...(params ? { params } : {})
});

describe('negotiateVersion', () => {
  it('answers a supported version with itself, anything else with the newest', () => {
    expect(negotiateVersion('2025-06-18')).toBe('2025-06-18');
    expect(negotiateVersion('2024-11-05')).toBe(PROTOCOL_VERSIONS[0]);
    expect(negotiateVersion(undefined)).toBe(PROTOCOL_VERSIONS[0]);
  });
});

describe('handleMessage', () => {
  it('initializes with tools only and the server instructions', async () => {
    const r = await handleMessage(request('initialize', { protocolVersion: '2025-03-26' }), host);
    expect(r).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'azumus' }
      }
    });
    expect((r as { result: { instructions: string } }).result.instructions).toContain(
      'never change'
    );
  });

  it('answers ping and lists the tools', async () => {
    expect(await handleMessage(request('ping'), host)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {}
    });
    const list = await handleMessage(request('tools/list'), host);
    expect(
      (list as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name)
    ).toEqual(['echo']);
  });

  it('calls a tool with its arguments', async () => {
    const r = await handleMessage(
      request('tools/call', { name: 'echo', arguments: { a: 1 } }),
      host
    );
    expect(r).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: '{"a":1}' }] }
    });
  });

  it('refuses an unknown tool, a missing name and arguments that are no object', async () => {
    for (const params of [{ name: 'nope' }, {}, { name: 'echo', arguments: [1] }]) {
      const r = await handleMessage(request('tools/call', params), host);
      expect(r).toMatchObject({ error: { code: -32602 } });
    }
  });

  it('turns a failing tool into a tool error without details', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await handleMessage(request('tools/call', { name: 'boom' }), host);
    expect(r).toMatchObject({ result: { isError: true } });
    expect(JSON.stringify(r)).not.toContain('database down');
    spy.mockRestore();
  });

  it('answers notifications and client responses with nothing', async () => {
    expect(
      await handleMessage(request('notifications/initialized', undefined, null), host)
    ).toBeNull();
    expect(await handleMessage({ jsonrpc: '2.0', id: 5, result: {} }, host)).toBeNull();
  });

  it('refuses unknown methods and malformed messages', async () => {
    expect(await handleMessage(request('resources/list'), host)).toMatchObject({
      error: { code: -32601 }
    });
    for (const bad of [
      null,
      'x',
      { jsonrpc: '1.0', id: 1, method: 'ping' },
      { jsonrpc: '2.0', id: {}, method: 'ping' }
    ]) {
      expect(await handleMessage(bad, host)).toMatchObject({ id: null, error: { code: -32600 } });
    }
  });
});
