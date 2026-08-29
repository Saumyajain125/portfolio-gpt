import { z } from 'zod';
import { TOOL_SCHEMAS, toolJsonSchema, type ToolName } from 'shared';
import { ToolRegistry } from './tool-registry.service';
import type { ToolDefinition, ToolSideEffect } from './tool.types';

const fakeLogger = { error: () => {}, warn: () => {} } as never;
const ctx = { userId: 'u-1', conversationId: 'c-1', traceId: 't-1' };

function fakeTool(
  name: string,
  schema: z.ZodType,
  handler: ToolDefinition['handler'],
  sideEffect: ToolSideEffect = 'none',
): ToolDefinition {
  return { name: name as ToolDefinition['name'], sideEffect, schema, handler };
}

/** Build a registry from fake tools (no DB) to exercise dispatch guards. */
function buildRegistry(overrides: Partial<Record<string, ToolDefinition>> = {}) {
  const noop = fakeTool('search_documents', z.object({}), async () => ({}));
  const holdings =
    overrides.get_holdings ??
    fakeTool('get_holdings', z.object({ required: z.string() }), async () => ({
      ok: 1,
    }));
  return new ToolRegistry(
    fakeLogger,
    holdings as never,
    fakeTool('get_transactions', z.object({}), async () => ({})) as never,
    fakeTool('calculate_xirr', z.object({}), async () => ({})) as never,
    fakeTool('get_asset_allocation', z.object({}), async () => ({})) as never,
    fakeTool('compare_funds', z.object({}), async () => ({})) as never,
    (overrides.search_documents ?? noop) as never,
    fakeTool('query_portfolio', z.object({}), async () => ({})) as never,
    fakeTool('project_scenario', z.object({}), async () => ({})) as never,
    fakeTool('get_financial_profile', z.object({}), async () => ({})) as never,
    (overrides.save_financial_profile ??
      fakeTool(
        'save_financial_profile',
        z.object({}),
        async () => ({}),
        'write_own_profile',
      )) as never,
    fakeTool('plan_goals', z.object({}), async () => ({})) as never,
  );
}

describe('ToolRegistry.dispatch', () => {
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
      search_documents: fakeTool('search_documents', z.object({}), async () => {
        throw new Error('boom');
      }),
    });
    const out = await registry.dispatch('search_documents', {}, ctx);
    expect(out.ok).toBe(false);
    expect(out.errorCode).toBe('TOOL_ERROR');
  });

  it('denies and counts a dispatch with no session userId (Guard 2 tripwire)', async () => {
    const registry = buildRegistry();
    const out = await registry.dispatch('get_holdings', { required: 'x' }, {
      ...ctx,
      userId: '',
    });
    expect(out.ok).toBe(false);
    expect(out.errorCode).toBe('SCOPING_VIOLATION');
    expect(registry.scopingViolationCount).toBe(1);
  });

  it('exposes provider specs for every registered tool', () => {
    const registry = buildRegistry();
    const specs = registry.specs();
    expect(specs).toHaveLength(11);
    expect(specs.every((s) => s.description.length > 0 && s.inputSchema)).toBe(true);
  });
});

/**
 * The assertion was "every tool is 'none'". Planning needs the agent to remember
 * what the user tells it, so the rule is now an allowlist: profile writes are
 * admitted, and everything that could reach another user or the outside world
 * still fails boot.
 */
describe('ToolRegistry side-effect allowlist (GUARDRAILS L2 #3)', () => {
  it('admits a tool that writes only the caller\'s own profile', () => {
    expect(() => buildRegistry()).not.toThrow();
  });

  it('fails to construct on an unrestricted write', () => {
    expect(() =>
      buildRegistry({
        search_documents: fakeTool(
          'search_documents',
          z.object({}),
          async () => ({}),
          'write',
        ),
      }),
    ).toThrow(/side effects must be one of/i);
  });

  it('fails to construct on a tool that can send', () => {
    expect(() =>
      buildRegistry({
        save_financial_profile: fakeTool(
          'save_financial_profile',
          z.object({}),
          async () => ({}),
          'send',
        ),
      }),
    ).toThrow(/side effects must be one of/i);
  });

  it('fails to construct on a tool that calls out externally', () => {
    expect(() =>
      buildRegistry({
        search_documents: fakeTool(
          'search_documents',
          z.object({}),
          async () => ({}),
          'external',
        ),
      }),
    ).toThrow(/side effects must be one of/i);
  });
});

describe('tool schemas expose no caller identity (acceptance criterion)', () => {
  it('no tool input schema has a user/account parameter', () => {
    const forbidden = /^(user|user_id|userid|account|account_id|owner)$/i;
    for (const name of Object.keys(TOOL_SCHEMAS) as ToolName[]) {
      const schema = toolJsonSchema(name) as { properties?: Record<string, unknown> };
      const props = Object.keys(schema.properties ?? {});
      expect(props.filter((p) => forbidden.test(p))).toEqual([]);
    }
  });
});
