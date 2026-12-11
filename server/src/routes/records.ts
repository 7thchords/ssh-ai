import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { readRecordDay, readRecordsTree } from '../archive.js';
import type { Turn } from '../types.js';

function hasAssistant(turn: Turn): boolean {
  return turn.events.some((event) => event.type === 'assistant' && event.content.trim());
}

export async function registerRecordRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/api/records/tree', async () => readRecordsTree(ctx.store));

  app.get('/api/records/day', async (request, reply) => {
    const { machineId, date } = request.query as { machineId?: string; date?: string };
    if (!machineId || !date) return reply.code(400).send({ error: '缺少 machineId 或 date' });
    const doc = readRecordDay(ctx.store, machineId, date);
    if (!doc) return reply.code(404).send({ error: '没有这一天的记录' });
    return doc;
  });

  app.get('/api/records/turns', async (request, reply) => {
    const { runIds } = request.query as { runIds?: string };
    const ids = (runIds ?? '').split(',').map((item) => item.trim()).filter(Boolean);
    if (ids.length === 0) return reply.code(400).send({ error: '缺少 runIds' });
    const turns = ids
      .map((id) => ctx.store.data.turns.find((turn) => turn.id === id))
      .filter((turn): turn is Turn => Boolean(turn));
    return turns;
  });

  app.get('/api/history', async (request) => {
    const { machineId, before, excludeSessionId } = request.query as {
      machineId?: string;
      before?: string;
      excludeSessionId?: string;
      limit?: string;
    };
    const rawLimit = Number((request.query as { limit?: string }).limit ?? 5);
    const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 5, 1), 20);
    if (!machineId) return { turns: [], nextCursor: null };

    let turns = ctx.store.data.turns
      .filter((turn) => turn.machineId === machineId && turn.status === 'done' && hasAssistant(turn))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

    if (excludeSessionId) turns = turns.filter((turn) => turn.sessionId !== excludeSessionId);
    if (before) turns = turns.filter((turn) => turn.startedAt < before);

    const page = turns.slice(0, limit);
    const nextCursor = page.length === limit ? page[page.length - 1].startedAt : null;
    return { turns: page.slice().reverse(), nextCursor };
  });
}
