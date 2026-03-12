// Provider abstraction - unified interface for OpenAI, Anthropic, Google Gemini, xAI

const PROVIDERS = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'],
    defaultModel: 'gpt-4o-mini',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    models: ['claude-sonnet-4-20250514', 'claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022'],
    defaultModel: 'claude-3-5-haiku-20241022',
    endpoint: 'https://api.anthropic.com/v1/messages',
    authHeader: (key) => ({
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    }),
  },
  google: {
    id: 'google',
    name: 'Google Gemini',
    models: ['gemini-2.0-flash', 'gemini-1.5-pro', 'gemini-1.5-flash'],
    defaultModel: 'gemini-2.0-flash',
    endpoint: (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    authHeader: (key) => ({}), // API key in URL
  },
  xai: {
    id: 'xai',
    name: 'xAI (Grok)',
    models: ['grok-4-1-fast-reasoning', 'grok-2-latest', 'grok-3-mini'],
    defaultModel: 'grok-4-1-fast-reasoning',
    endpoint: 'https://api.x.ai/v1/responses',
    authHeader: (key) => ({ Authorization: `Bearer ${key}` }),
  },
};

// Convert BROWSER_TOOLS to OpenAI-style tools format (used by OpenAI, Anthropic, Gemini)
function toOpenAITools(tools) {
  return tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));
}

/**
 * Convert our toolOutputs to OpenAI tool results format
 */
function toOpenAIToolResults(toolOutputs) {
  return (toolOutputs || []).map((t) => ({
    role: 'tool',
    tool_call_id: t.call_id ?? t.callId,
    content: typeof t.output === 'string' ? t.output : JSON.stringify(t.output || {}),
  }));
}

/**
 * Build OpenAI assistant message with tool_calls from our functionCalls
 */
function toOpenAAssistantMessage(text, functionCalls) {
  return {
    role: 'assistant',
    content: text || null,
    tool_calls: (functionCalls || []).map((fc) => ({
      id: fc.callId,
      type: 'function',
      function: { name: fc.name, arguments: JSON.stringify(fc.args || {}) },
    })),
  };
}

/**
 * Normalized response: { functionCalls, text, usage, responseId, thought, _httpStatus }
 * messages: full array (caller builds it for follow-up with assistant + tool results)
 */
async function requestOpenAI(apiKey, model, messages, tools) {
  const headers = {
    'Content-Type': 'application/json',
    ...PROVIDERS.openai.authHeader(apiKey),
  };
  const openAITools = toOpenAITools(tools);
  const body = {
    model,
    messages,
    tools: openAITools.length ? openAITools : undefined,
    tool_choice: openAITools.length ? 'auto' : undefined,
  };

  const res = await fetch(PROVIDERS.openai.endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || data.message || `HTTP ${res.status}`);

  const msg = data.choices?.[0]?.message;
  const toolCalls = (msg?.tool_calls || []).map((tc) => ({
    name: tc.function?.name,
    args: (() => {
      try {
        return JSON.parse(tc.function?.arguments || '{}');
      } catch (_) {
        return {};
      }
    })(),
    callId: tc.id,
  }));
  let text = msg?.content || '';
  if (typeof text === 'object' && Array.isArray(text)) {
    text = text.filter((c) => c.type === 'text').map((c) => c.text).join('');
  }
  const usage = data.usage ? { input_tokens: data.usage.prompt_tokens, output_tokens: data.usage.completion_tokens } : null;
  const thought = (text.match(/Thought:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i) || text.match(/Reasoning:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i))?.[1]?.trim() || null;

  return {
    functionCalls: toolCalls.map((tc) => ({ name: tc.name, args: tc.args, callId: tc.callId })),
    text,
    usage,
    responseId: data.id,
    thought,
    _httpStatus: res.status,
  };
}

async function requestAnthropic(apiKey, model, messages, toolOutputs, tools) {
  const headers = {
    'Content-Type': 'application/json',
    ...PROVIDERS.anthropic.authHeader(apiKey),
  };
  const openAITools = toOpenAITools(tools);

  function openAIToAnthropicMessages(msgs) {
    const out = [];
    for (const m of msgs) {
      if (m.role === 'system') continue;
      if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
        const blocks = [];
        if (m.content && typeof m.content === 'string') blocks.push({ type: 'text', text: m.content });
        for (const tc of m.tool_calls) {
          let input = {};
          try { input = JSON.parse(tc.function?.arguments || '{}'); } catch (_) {}
          blocks.push({ type: 'tool_use', id: tc.id, name: tc.function?.name || tc.name, input });
        }
        out.push({ role: 'assistant', content: blocks });
      } else if (m.role === 'tool') {
        const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
        out.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content }] });
      } else {
        const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
        out.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content });
      }
    }
    return out;
  }

  let reqMessages = toolOutputs ? [] : openAIToAnthropicMessages(messages);
  if (toolOutputs) {
    for (const m of messages) {
      if (m.role === 'system') continue;
      reqMessages.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) });
    }
  }
  if (messages.some((m) => m.role === 'system')) {
    reqMessages = [{ role: 'user', content: `System: ${messages.find((m) => m.role === 'system').content}` }, ...reqMessages.filter((m) => m.role !== 'user' || m.content !== `System: ${messages.find((m) => m.role === 'system').content}`)];
  }

  if (toolOutputs && toolOutputs.length > 0) {
    const lastBlock = toolOutputs[toolOutputs.length - 1];
    const toolUseBlocks = (lastBlock?.content || []).filter((c) => c.type === 'tool_use').map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: typeof c.input === 'string' ? JSON.parse(c.input || '{}') : c.input }));
    reqMessages = [...reqMessages.slice(0, -1), { role: 'assistant', content: toolUseBlocks }, ...toolOutputs.map((t) => ({ role: 'user', content: t.content }))];
  }

  const body = {
    model,
    max_tokens: 4096,
    system: messages.find((m) => m.role === 'system')?.content || '',
    messages: reqMessages.filter((m) => m.role !== 'system' || !body.system),
    tools: openAITools.length ? openAITools : undefined,
  };
  if (body.system) delete body.messages;
  body.messages = reqMessages.filter((m) => m.role !== 'user' || !String(m.content || '').startsWith('System:'));

  const res = await fetch(PROVIDERS.anthropic.endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || data.message || `HTTP ${res.status}`);

  const content = data.content || [];
  const toolUseBlocks = content.filter((c) => c.type === 'tool_use');
  const textBlocks = content.filter((c) => c.type === 'text');
  const text = textBlocks.map((c) => c.text).join('');
  const functionCalls = toolUseBlocks.map((tc) => ({
    name: tc.name,
    args: typeof tc.input === 'object' ? tc.input : (() => {
      try {
        return JSON.parse(tc.input || '{}');
      } catch (_) {
        return {};
      }
    })(),
    callId: tc.id,
  }));
  const usage = data.usage ? { input_tokens: data.usage.input_tokens, output_tokens: data.usage.output_tokens } : null;
  const thought = (text.match(/Thought:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i) || text.match(/Reasoning:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i))?.[1]?.trim() || null;

  return {
    functionCalls,
    text,
    usage,
    responseId: data.id,
    thought,
    _httpStatus: res.status,
  };
}

async function requestGoogle(apiKey, model, messages, toolOutputs, tools) {
  const openAITools = tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));
  const url = `${PROVIDERS.google.endpoint(model)}?key=${encodeURIComponent(apiKey)}`;
  const parts = [];
  for (const m of messages) {
    if (m.role === 'system') parts.push({ role: 'user', parts: [{ text: `System: ${m.content}` }] });
    else if (m.role === 'user') parts.push({ role: 'user', parts: [{ text: m.content }] });
    else if (m.role === 'assistant') parts.push({ role: 'model', parts: [{ text: m.content }] });
  }
  if (toolOutputs && toolOutputs.length > 0) {
    for (const to of toolOutputs) {
      if (to.role === 'model' && to.parts) {
        for (const p of to.parts) {
          if (p.functionCall) parts.push({ role: 'model', parts: [{ functionCall: p.functionCall }] });
        }
      }
      if (to.role === 'user' && to.parts) {
        for (const p of to.parts) {
          if (p.functionResponse) parts.push({ role: 'user', parts: [{ functionResponse: p.functionResponse }] });
        }
      }
    }
  }

  const contents = [];
  let lastRole = null;
  for (const p of parts) {
    if (p.role !== lastRole) {
      contents.push({ role: p.role === 'model' ? 'model' : 'user', parts: p.parts });
      lastRole = p.role;
    } else {
      contents[contents.length - 1].parts.push(...p.parts);
    }
  }

  const body = {
    contents,
    generationConfig: { temperature: 0.7, maxOutputTokens: 4096 },
    tools: openAITools.length ? [{ functionDeclarations: openAITools }] : undefined,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || data.message || `HTTP ${res.status}`);

  const cand = data.candidates?.[0];
  const textPart = cand?.content?.parts?.find((p) => p.text);
  const funcPart = cand?.content?.parts?.find((p) => p.functionCall);
  const text = textPart?.text || '';
  const functionCalls = funcPart?.functionCall ? [{ name: funcPart.functionCall.name, args: funcPart.functionCall.args || {}, callId: `gc-${Date.now()}` }] : [];
  const usage = data.usageMetadata ? { input_tokens: data.usageMetadata.promptTokenCount, output_tokens: data.usageMetadata.candidatesTokenCount } : null;
  const thought = (text.match(/Thought:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i) || text.match(/Reasoning:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i))?.[1]?.trim() || null;

  return {
    functionCalls,
    text,
    usage,
    responseId: data.candidates?.[0]?.content?.parts?.[0] ? `gc-${Date.now()}` : null,
    thought,
    _httpStatus: res.status,
  };
}

async function requestXAI(apiKey, model, messages, toolOutputs, previousResponseId, tools) {
  const body = {
    model,
    input: toolOutputs ? toolOutputs : messages,
    tools,
  };
  if (previousResponseId) {
    body.previous_response_id = previousResponseId;
    body.tool_choice = 'auto';
  }

  const res = await fetch(PROVIDERS.xai.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...PROVIDERS.xai.authHeader(apiKey),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || data.message || `HTTP ${res.status}`);

  const output = data.output || [];
  const functionCallsRaw = output.filter((item) => item.type === 'function_call');
  const functionCalls = functionCallsRaw.map((fc) => ({
    name: fc.function?.name ?? fc.name,
    args: (() => {
      try {
        return JSON.parse(fc.function?.arguments ?? fc.arguments ?? '{}');
      } catch (_) {
        return {};
      }
    })(),
    callId: fc.call_id ?? fc.callId,
  }));
  let text = '';
  for (const item of output) {
    const c = item?.content;
    if (Array.isArray(c)) for (const x of c) if (x?.text) text += x.text;
    else if (typeof c === 'string') text += c;
  }
  if (!text) text = data.output_text || '';
  const usage = data.usage ? { input_tokens: data.usage.input_tokens ?? data.usage.prompt_tokens, output_tokens: data.usage.output_tokens ?? data.usage.completion_tokens } : null;
  const thought = (text.match(/Thought:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i) || text.match(/Reasoning:\s*([\s\S]*?)(?=\n\s*(?:Action:|Observation:|FINAL ANSWER:)|$)/i))?.[1]?.trim() || null;

  return {
    functionCalls,
    text,
    usage,
    responseId: data.id,
    thought,
    _httpStatus: res.status,
  };
}

async function providerRequest(providerId, apiKey, model, messages, tools, { toolOutputs, previousResponseId } = {}) {
  const provider = PROVIDERS[providerId];
  if (!provider) throw new Error(`Unknown provider: ${providerId}`);

  switch (providerId) {
    case 'openai':
      return requestOpenAI(apiKey, model, messages, tools);
    case 'anthropic':
      return requestAnthropic(apiKey, model, messages, toolOutputs, tools);
    case 'google':
      return requestGoogle(apiKey, model, messages, toolOutputs, tools);
    case 'xai':
      return requestXAI(apiKey, model, messages, toolOutputs, previousResponseId, tools);
    default:
      throw new Error(`Provider ${providerId} not implemented`);
  }
}

// Expose for service worker (importScripts) and popup (script tag)
if (typeof self !== 'undefined') {
  self.PROVIDERS = PROVIDERS;
  self.providerRequest = providerRequest;
  self.toOpenAIToolResults = toOpenAIToolResults;
  self.toOpenAAssistantMessage = toOpenAAssistantMessage;
}
