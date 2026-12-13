// Công cụ MCP chuẩn: mọi IDE/agent không có hook Claude vẫn bị kiểm soát bằng cùng logic core.
import path from 'node:path';
import { writeJson, readJson } from '../util/fsx.mjs';
import { loadConfig } from '../config.mjs';
import { runPreflight } from '../preflight.mjs';
import { discoverAll, discoverTask } from '../discover.mjs';
import { verify } from '../verify/index.mjs';
import { search } from '../memory/store.mjs';
import { loadFeatureList } from '../state.mjs';
import { sessionFiles } from '../rules/session.mjs';
import { validateVerdict } from '../providers/base.mjs';
import { loadGraph, queryGraph, QUERIES } from '../graph/query.mjs';
import { queryTelemetry, telemetryStats } from '../memory/telemetry.mjs';
import { route } from '../router/index.mjs';
import { scoreRepo } from '../score/index.mjs';
import { loadProtocol, protocolRoot, schemaFor, validateDoc } from '../schema/index.mjs';
import { LEARNING_TOOL, learningProposals } from './learning.mjs';

const str = (description) => ({ type: 'string', description });

export const TOOLS = [
  LEARNING_TOOL,
  {
    name: 'preflight',
    description: 'Kiểm sức khoẻ môi trường đầu phiên: READY | RELOCATED | ENVIRONMENT_BLOCKED',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'discover',
    description: 'Discover-First: cập nhật capabilities.json; có taskId thì ghi discovery.ok cho task',
    inputSchema: { type: 'object', properties: { taskId: str('Mã task, vd F-007') } },
  },
  {
    name: 'verify',
    description: 'Chạy cổng nghiệm thu tĩnh (tamper, scope, content, duplicate, lint, typecheck, test)',
    inputSchema: { type: 'object', properties: { mode: { type: 'string', enum: ['fast', 'full'] } } },
  },
  {
    name: 'memory_search',
    description: 'Tra cứu bộ nhớ lạnh FTS5 (vault + spool + ghi chú)',
    inputSchema: {
      type: 'object',
      properties: { query: str('Từ khoá'), limit: { type: 'number' } },
      required: ['query'],
    },
  },
  {
    name: 'task_status',
    description: 'Trạng thái task (một hoặc tất cả) trong feature_list.json',
    inputSchema: { type: 'object', properties: { taskId: str('Mã task; bỏ trống = tất cả') } },
  },
  {
    name: 'submit_verdict',
    description: 'Evaluator nộp verdict JSON {verdict, issues, requiredRework, confidence}',
    inputSchema: {
      type: 'object',
      required: ['taskId', 'verdict'],
      properties: {
        taskId: str('Mã task'),
        verdict: { type: 'string', enum: ['PASS', 'REJECT'] },
        issues: { type: 'array', items: { type: 'string' } },
        requiredRework: { type: 'array', items: { type: 'string' } },
        confidence: { type: 'number' },
      },
    },
  },
  {
    name: 'graph_query',
    description: 'Truy vấn Knowledge Graph (symbol, deps, rdeps, impact, module, hotspots, stats)',
    inputSchema: {
      type: 'object',
      required: ['kind'],
      properties: {
        kind: { type: 'string', enum: Object.keys(QUERIES) },
        arg: str('Tên symbol / đường dẫn file / tên module / số hotspot'),
        rebuild: { type: 'boolean' },
      },
    },
  },
  {
    name: 'telemetry_stats',
    description: 'Thống kê telemetry các lần chạy, nhóm theo provider|stack|risk|taskType|profile|model',
    inputSchema: { type: 'object', properties: { by: str('Trường nhóm, mặc định provider') } },
  },
  {
    name: 'route_task',
    description: 'Adaptive Router: đề xuất provider/model/profile/budget cho task theo telemetry',
    inputSchema: { type: 'object', required: ['taskId'], properties: { taskId: str('Mã task') } },
  },
  {
    name: 'readiness_score',
    description: 'Agent-Readiness Score 0–100 của dự án (7 tiêu chí) kèm gợi ý cải thiện',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'validate_json',
    description: 'Validate một file JSON của dự án theo Open Harness Protocol (schema theo catalog hoặc chỉ định)',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: { path: str('Đường dẫn tương đối từ gốc dự án'), schema: str('Tên schema, vd lock.schema.json') },
    },
  },
];

/**
 * @param {string} name
 * @param {object} args
 * @param {{root:string, env:object}} ctx
 */
export async function callTool(name, args, ctx) {
  const config = loadConfig(ctx.root);
  switch (name) {
    case 'preflight':
      return runPreflight({ root: ctx.root, env: ctx.env, config });
    case 'discover': {
      if (args.taskId) return discoverTask(ctx.root, config, args.taskId, ctx.env);
      const caps = await discoverAll(ctx.root, config, ctx.env);
      return { files: Object.keys(caps.files).length };
    }
    case 'verify': {
      const r = await verify({ root: ctx.root, mode: args.mode ?? 'fast', config, env: ctx.env });
      return {
        status: r.status,
        gates: r.gates.map((g) => ({ name: g.name, status: g.status, details: g.details, tail: g.tail })),
      };
    }
    case 'memory_search':
      return { results: await search(ctx.root, args.query, { limit: args.limit ?? 10 }) };
    case 'task_status': {
      const tasks = loadFeatureList(ctx.root).tasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        attempts: t.attempts,
        risk: t.risk,
        depends_on: t.depends_on ?? [],
      }));
      return args.taskId
        ? (tasks.find((t) => t.id === args.taskId) ?? { error: `Không có task ${args.taskId}` })
        : { tasks };
    }
    case 'submit_verdict': {
      const verdict = {
        verdict: args.verdict,
        issues: args.issues ?? [],
        requiredRework: args.requiredRework ?? [],
        confidence: args.confidence ?? 0.5,
      };
      const errors = validateVerdict(verdict);
      if (errors.length) return { accepted: false, errors };
      if (!loadFeatureList(ctx.root).tasks.some((t) => t.id === args.taskId))
        return { accepted: false, errors: ['taskId không tồn tại'] };
      const file = sessionFiles(ctx.root).verdict;
      writeJson(file, { taskId: args.taskId, ...verdict, submittedAt: new Date().toISOString(), via: 'mcp' });
      return { accepted: true, stored: readJson(file) };
    }
    case 'graph_query': {
      const g = await loadGraph(ctx.root, config, { rebuild: Boolean(args.rebuild), env: ctx.env });
      return queryGraph(g, args.kind, args.arg);
    }
    case 'telemetry_stats':
      return telemetryStats(ctx.root, { by: args.by ?? 'provider' }, { env: ctx.env });
    case 'route_task': {
      const task = loadFeatureList(ctx.root).tasks.find((t) => t.id === args.taskId);
      if (!task) return { error: `Không có task ${args.taskId}` };
      return route({ task, config, rows: await queryTelemetry(ctx.root, {}, { env: ctx.env }) });
    }
    case 'readiness_score':
      return scoreRepo(ctx.root, { env: ctx.env });
    case 'learn_proposals':
      return learningProposals(ctx.root, args);
    case 'validate_json': {
      const ohp = loadProtocol(protocolRoot(ctx.root));
      const rel = String(args.path).replace(/\\/g, '/');
      const schema = args.schema ?? schemaFor(ohp.catalog, rel);
      if (!schema || schema === 'external') return { valid: null, error: `Không có schema cho ${rel}` };
      let doc;
      try {
        doc = readJson(path.join(ctx.root, rel));
      } catch (err) {
        return { valid: false, schema, errors: [`không đọc được JSON: ${err.message}`] };
      }
      const errors = validateDoc(ohp, schema, doc);
      return { valid: errors.length === 0, schema, errors };
    }
    default:
      throw Object.assign(new Error(`Tool không tồn tại: ${name}`), { rpcCode: -32602 });
  }
}
