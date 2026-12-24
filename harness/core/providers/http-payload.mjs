// Pure provider payloads preserve system prompts, caching and thinking configuration.
import { reasoningToThinkingBudget } from '../router/reasoning.mjs';

const DYNAMIC_MARKER = '<!-- DYNAMIC_CONTEXT -->';
export function splitMarker(prompt) {
  const text = String(prompt ?? '');
  const idx = text.indexOf(DYNAMIC_MARKER);
  if (idx < 0) return { staticPrefix: '', dynamicBody: text };
  return {
    staticPrefix: text.slice(0, idx).trim(),
    dynamicBody: text.slice(idx + DYNAMIC_MARKER.length).trim(),
  };
}

export function buildHttpPayload(name, model, prompt, { maxTokens = 4096, singleShot = false, reasoningEffort } = {}) {
  const { staticPrefix, dynamicBody } = splitMarker(prompt);
  const thinkingBudget = reasoningToThinkingBudget(reasoningEffort);
  if (name === 'anthropic-api') {
    const useThinking = thinkingBudget && maxTokens > thinkingBudget;
    const thinking = useThinking ? { thinking: { type: 'enabled', budget_tokens: thinkingBudget } } : {};
    if (staticPrefix) {
      return {
        model,
        max_tokens: maxTokens,
        ...thinking,
        system: [{ type: 'text', text: staticPrefix, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: dynamicBody }],
      };
    }
    return { model, max_tokens: maxTokens, ...thinking, messages: [{ role: 'user', content: dynamicBody }] };
  }
  if (name === 'gemini-api') {
    const disableThinking = singleShot && /gemini-2\.5-flash/i.test(String(model ?? ''));
    let thinkingConfig;
    if (disableThinking) thinkingConfig = { thinkingBudget: 0 };
    else if (thinkingBudget) thinkingConfig = { thinkingBudget };
    const generationConfig = {
      maxOutputTokens: maxTokens,
      ...(thinkingConfig ? { thinkingConfig } : {}),
    };
    return {
      ...(staticPrefix ? { systemInstruction: { parts: [{ text: staticPrefix }] } } : {}),
      contents: [{ parts: [{ text: dynamicBody }] }],
      generationConfig,
    };
  }
  const messages = staticPrefix
    ? [
        { role: 'system', content: staticPrefix },
        { role: 'user', content: dynamicBody },
      ]
    : [{ role: 'user', content: dynamicBody }];
  if (name === 'ollama') return { model, stream: false, messages };
  const isReasoningModel = /(?:^|\/)(?:o[134]|gpt-5)/i.test(String(model ?? ''));
  if (reasoningEffort && isReasoningModel) {
    return { model, max_completion_tokens: maxTokens, reasoning_effort: reasoningEffort, messages };
  }
  return { model, max_tokens: maxTokens, messages };
}
