// Direct providers use fetch and return the same normalized contract as CLI provider adapters.
// harness-allow G11 — provider endpoint and model registries are transport protocol constants.
import { readSecret } from './secrets.mjs';
import { estimateCost } from '../memory/telemetry.mjs';
import { loadConfig } from '../config.mjs';
import { estimateCost as tokenCost } from './base.mjs';

const ENDPOINTS = {
  'anthropic-api': 'https://api.anthropic.com/v1/messages',
  'openai-api': 'https://api.openai.com/v1/chat/completions',
  'gemini-api': 'https://generativelanguage.googleapis.com/v1beta/models',
  'openrouter-api': 'https://openrouter.ai/api/v1/chat/completions',
  ollama: 'http://127.0.0.1:11434/api/chat',
};
const DEFAULT_MODELS = {
  'anthropic-api': 'claude-sonnet-4-5',
  'openai-api': 'gpt-4.1-mini',
  'gemini-api': 'gemini-2.5-flash',
  'openrouter-api': 'openai/gpt-4.1-mini',
  ollama: 'llama3.2',
};

export function createHttpProvider(name, options = {}) {
  if (!ENDPOINTS[name]) throw new Error(`HTTP provider không được hỗ trợ: ${name}`);
  const model = options.model ?? DEFAULT_MODELS[name];
  const endpoint = endpointFor(name, options.baseUrl);
  if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('Endpoint cần HTTP hoặc HTTPS.');
  return {
    name,
    model,
    kind: 'http',
    async run(request) {
      const started = Date.now();
      const key = options.apiKey ?? readSecret(name);
      if (name !== 'ollama' && !key)
        throw providerError(name, model, 'API key chưa được lưu ở cài đặt bảo mật HANESS.');
      const controller = AbortSignal.timeout(request.budget?.timeoutMs ?? 120000);
      const signal = request.signal ? AbortSignal.any([request.signal, controller]) : controller;
      const singleShot = Boolean(request.singleShot);
      const maxTokens = request.budget?.maxTokens ?? options.maxTokens ?? (singleShot ? 4096 : 8192);
      try {
        const result = await fetch(endpointFor(name, options.baseUrl, model, key), {
          method: 'POST',
          headers: headers(name, key),
          body: JSON.stringify(
            buildHttpPayload(name, model, request.prompt, {
              maxTokens,
              singleShot,
              reasoningEffort: request.reasoningEffort,
            }),
          ),
          signal,
        });
        const raw = await result.text();
        if (!result.ok) throw providerError(name, model, safeMessage(raw, result.status), result.status, raw, key);
        const parsed = JSON.parse(raw);
        const choice = parsed.choices?.[0];
        const finish = choice?.finish_reason ?? parsed.stop_reason ?? parsed.candidates?.[0]?.finishReason;
        if (['length', 'max_tokens', 'MAX_TOKENS'].includes(finish))
          throw providerError(
            name,
            model,
            'AI trả lời bị cắt vì hết giới hạn token; cần chạy lại với giới hạn lớn hơn.',
          );
        if (
          choice?.message?.refusal ||
          ['refusal', 'content_filter', 'SAFETY'].includes(finish) ||
          parsed.promptFeedback?.blockReason ||
          parsed.content?.some((part) => part.type === 'refusal')
        )
          throw providerError(name, model, 'Provider từ chối xử lý yêu cầu này.');
        const usage = usageOf(name, parsed);
        const config =
          options.config ?? (request.cwd ? loadConfig(request.cwd) : { router: { pricing: options.pricing } });
        if (typeof usage.costUsd !== 'number') {
          usage.costUsd = config.router?.pricing?.[model]
            ? estimateCost(usage, model, config)
            : tokenCost(model, usage);
          if (name === 'ollama') usage.costUsd = 0;
        }
        return {
          provider: name,
          model,
          exitCode: 0,
          output: textOf(name, parsed),
          failure: null,
          stderr: '',
          durationMs: Date.now() - started,
          usage,
        };
      } catch (error) {
        if (error.code) throw error;
        throw providerError(
          name,
          model,
          error.name === 'TimeoutError' ? 'Provider hết thời gian chờ.' : error.message,
          1,
          '',
          key,
        );
      }
    },
  };
}

function headers(name, key) {
  const common = { 'content-type': 'application/json' };
  if (name === 'anthropic-api') return { ...common, 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  if (name === 'gemini-api') return { ...common, 'x-goog-api-key': key };
  if (name === 'ollama') return common;
  return { ...common, authorization: `Bearer ${key}` };
}

function endpointFor(name, baseUrl, model) {
  if (!baseUrl) {
    if (name !== 'gemini-api') return new URL(ENDPOINTS[name]);
    return new URL(`${ENDPOINTS[name]}/${encodeURIComponent(model)}:generateContent`);
  }
  const base = new URL(baseUrl);
  if (name === 'ollama') base.pathname = `${base.pathname.replace(/\/$/, '')}/api/chat`;
  else if (name === 'gemini-api')
    base.pathname = `${base.pathname.replace(/\/$/, '')}/${encodeURIComponent(model)}:generateContent`;
  else {
    const route = name === 'anthropic-api' ? 'messages' : 'chat/completions';
    base.pathname = `${base.pathname.replace(/\/$/, '')}/${route}`;
  }
  return base;
}

function textOf(name, data) {
  if (name === 'anthropic-api') return (data.content ?? []).map((part) => part.text ?? '').join('\n');
  if (name === 'gemini-api')
    return (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? '').join('\n');
  return data.message?.content ?? data.choices?.[0]?.message?.content ?? '';
}
function usageOf(name, data) {
  const usage = name === 'anthropic-api' ? data.usage : (data.usage ?? data.usageMetadata);
  return {
    inputTokens: usage?.input_tokens ?? usage?.prompt_tokens ?? usage?.promptTokenCount ?? 0,
    outputTokens: usage?.output_tokens ?? usage?.completion_tokens ?? usage?.candidatesTokenCount ?? 0,
    cachedTokens:
      usage?.cachedContentTokenCount ??
      usage?.prompt_tokens_details?.cached_tokens ??
      usage?.cache_read_input_tokens ??
      0,
    costUsd: data.usage?.cost,
  };
}
function safeMessage(raw, status) {
  try {
    const data = JSON.parse(raw);
    return String(data.error?.message ?? data.message ?? `HTTP ${status}`).slice(0, 1000);
  } catch {
    return `Provider trả HTTP ${status}.`;
  }
}
function providerError(provider, model, message, exitCode = 1, rawDetail = '', suppliedSecret) {
  const secret = suppliedSecret ?? readSecret(provider);
  const safeText = secret ? String(message).split(secret).join('[đã ẩn]') : String(message);
  const safeDetail = secret ? String(rawDetail).split(secret).join('[đã ẩn]') : String(rawDetail);
  return Object.assign(new Error(safeText), {
    code: 'PROVIDER_REQUEST_FAILED',
    provider,
    model,
    exitCode,
    rawDetail: safeDetail.slice(-2000),
    fixHint: 'Kiểm tra model, khóa API, URL và kết nối provider.',
  });
}

import { buildHttpPayload as payloadFor } from './http-payload.mjs';
export const buildHttpPayload = payloadFor;
