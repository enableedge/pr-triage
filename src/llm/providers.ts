/**
 * LLM providers. All return the raw text of a JSON answer.
 * Only fetch, no SDKs, so the Action bundle stays tiny.
 *
 * Default model names are guesses at what is on each free tier today; override with `model`.
 */

export type ProviderName = 'gemini' | 'groq' | 'openai' | 'ollama' | 'none';

export interface LlmConfig {
  provider: ProviderName;
  model?: string;
  apiKey?: string;
  /** For openai-compatible endpoints and Ollama. */
  baseUrl?: string;
  timeoutMs?: number;
}

export interface LlmProvider {
  name: ProviderName;
  model: string;
  complete(system: string, user: string): Promise<string>;
}

const DEFAULT_MODEL: Record<Exclude<ProviderName, 'none'>, string> = {
  gemini: 'gemini-3.5-flash',
  groq: 'llama-3.3-70b-versatile',
  openai: 'gpt-4o-mini',
  ollama: 'qwen3:8b',
};

async function post(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

function openAiCompatible(name: ProviderName, baseUrl: string, model: string, apiKey: string | undefined, timeoutMs: number): LlmProvider {
  return {
    name,
    model,
    async complete(system, user) {
      const data = (await post(
        `${baseUrl.replace(/\/$/, '')}/chat/completions`,
        apiKey ? { authorization: `Bearer ${apiKey}` } : {},
        {
          model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        },
        timeoutMs,
      )) as { choices?: { message?: { content?: string } }[] };
      return data.choices?.[0]?.message?.content ?? '';
    },
  };
}

export function createProvider(cfg: LlmConfig): LlmProvider | undefined {
  const timeoutMs = cfg.timeoutMs ?? 120_000;
  if (cfg.provider === 'none') return undefined;
  const model = cfg.model || DEFAULT_MODEL[cfg.provider];
  switch (cfg.provider) {
    case 'gemini': {
      if (!cfg.apiKey) throw new Error('gemini provider needs an API key');
      const key = cfg.apiKey.trim();
      return {
        name: 'gemini',
        model,
        async complete(system, user) {
          const data = (await post(
            // Query-string key: newer "AQ." keys are rejected in the x-goog-api-key header.
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${key}`,
            {},
            {
              systemInstruction: { parts: [{ text: system }] },
              contents: [{ role: 'user', parts: [{ text: user }] }],
              generationConfig: { temperature: 0, responseMimeType: 'application/json' },
            },
            timeoutMs,
          )) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
          return data.candidates?.[0]?.content?.parts?.filter((p) => !(p as { thought?: boolean }).thought).map((p) => p.text ?? '').join('') ?? '';
        },
      };
    }
    case 'groq':
      if (!cfg.apiKey) throw new Error('groq provider needs an API key');
      return openAiCompatible('groq', cfg.baseUrl || 'https://api.groq.com/openai/v1', model, cfg.apiKey, timeoutMs);
    case 'openai':
      return openAiCompatible('openai', cfg.baseUrl || 'https://api.openai.com/v1', model, cfg.apiKey, timeoutMs);
    case 'ollama': {
      const base = (cfg.baseUrl || 'http://127.0.0.1:11434').replace(/\/$/, '');
      return {
        name: 'ollama',
        model,
        async complete(system, user) {
          // Stream: on CPU a reply can take >5 min, and Node's fetch drops a request
          // whose response headers take longer than 300s. Streaming sends them at once.
          const res = await fetch(`${base}/api/chat`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              model,
              stream: true,
              format: 'json',
              ...(/qwen3|deepseek-r1|gpt-oss/i.test(model) ? { think: false } : {}),
              options: { temperature: 0, num_ctx: 16384 },
              messages: [
                { role: 'system', content: system },
                { role: 'user', content: user },
              ],
            }),
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (!res.ok || !res.body) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
          let out = '';
          let buf = '';
          const dec = new TextDecoder();
          for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
            buf += dec.decode(chunk, { stream: true });
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (!line) continue;
              const msg = JSON.parse(line) as { message?: { content?: string }; error?: string };
              if (msg.error) throw new Error(`Ollama: ${msg.error}`);
              out += msg.message?.content ?? '';
            }
          }
          return out;
        },
      };
    }
  }
}
