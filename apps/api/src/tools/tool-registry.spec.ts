import { z } from 'zod';
import { ToolRegistry } from './tool-registry.service';
import type { ToolDefinition } from './tool.types';

function fakeTool(
  name: string,
  schema: z.ZodType,
  handler: ToolDefinition['handler'],
): ToolDefinition {
  return { name: name as ToolDefinition['name'], schema, handler };
}

/** Build a registry from fake tools (no DB) to exercise dispatch guards. */
function buildRegistry(overrides: Partial<Record<string, ToolDefinition>> = {}) {
  const noop = fakeTool('noop', z.object({}), async () => ({}));
  const holdings =
    overrides.get_holdings ??
    fakeTool('get_holdings', z.object({ required: z.string() }), async () => ({
      ok: 1,
    }));
  return new ToolRegistry(
    holdings as never,
    fakeTool('get_transactions', z.object({}), async () => ({})) as never,
    fakeTool('calculate_xirr', z.object({}), async () => ({})) as never,
    fakeTool('get_asset_allocation', z.object({}), async () => ({})) as never,
    fakeTool('compare_funds', z.object({}), async () => ({})) as never,
    (overrides.search_documents ?? noop) as never,
  );
}

describe('ToolRegistry.dispatch', () => {
  const ctx = { userId: 'u-1' };

  it('returns a typed error for invalid args instead of throwing (Guard 1)', async () => {
    const registry = buildRegistry();
    const out = await registry.dispatch('get_holdings', {}, ctx);
    expect(out.ok).toBe(false);
    expect(out.errorCode).toBe('INVALID_ARGS');
    expect(out.result).toMatchObject({ error: 'Invalid arguments.' });
  });

  it('executes a valid call', async () => {
    const registry = buildRegistry();
    const out = await registry.dispatch('get_holdings', { required: 'x' }, ctx);
    expect(out.ok).toBe(true);
    expect(out.result).toEqual({ ok: 1 });
  });

  it('reports an unknown tool', async () => {
    const registry = buildRegistry();
    const out = await registry.dispatch('does_not_exist', {}, ctx);
    expect(out.ok).toBe(false);
    expect(out.errorCode).toBe('UNKNOWN_TOOL');
  });

  it('converts a thrown handler error into a typed tool error', async () => {
    const registry = buildRegistry({
      search_documents: {
        name: 'search_documents',
        schema: z.object({}),
        handler: async () => {
          throw new Error('boom');
        },
      },
    });
    const out = await registry.dispatch('search_documents', {}, ctx);
    expect(out.ok).toBe(false);
    expect(out.errorCode).toBe('TOOL_ERROR');
  });

  it('exposes provider specs for all six tools', () => {
    const registry = buildRegistry();
    const specs = registry.specs();
    expect(specs).toHaveLength(6);
    expect(specs.every((s) => s.description.length > 0 && s.inputSchema)).toBe(true);
  });
});
