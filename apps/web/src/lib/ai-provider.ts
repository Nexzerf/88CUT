import fs from 'node:fs/promises';
import { GoogleGenAI } from '@google/genai';
import type { AppSettings, StyleBlueprint } from '@/types/timeline';

export type ResolvedAiProvider = 'gemini' | 'ollama' | 'deterministic';

export interface AiJsonResult<T> {
  data: T | null;
  provider: ResolvedAiProvider;
  warning?: string;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  // Strip optional markdown code fences
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('Response did not contain valid JSON object');
  }
}

async function callGeminiJson(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  videoFilePath?: string;
}): Promise<unknown> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });

  const contents: Array<Record<string, unknown>> = [];
  if (params.videoFilePath) {
    const stat = await fs.stat(params.videoFilePath);
    if (stat.size <= 18 * 1024 * 1024) {
      const b64 = (await fs.readFile(params.videoFilePath)).toString('base64');
      contents.push({
        inlineData: {
          mimeType: 'video/mp4',
          data: b64,
        },
      });
    }
  }
  contents.push({ text: `${params.systemPrompt}\n\n${params.userPrompt}` });

  const response = await ai.models.generateContent({
    model: params.model || 'gemini-2.5-flash',
    contents: contents as unknown as string,
    config: {
      responseMimeType: 'application/json',
      temperature: 0.35,
    },
  });

  const text = response.text;
  if (!text) throw new Error('Empty Gemini response');
  return extractJsonObject(text);
}

async function callOllamaJson(params: {
  baseUrl: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<unknown> {
  const url = `${params.baseUrl.replace(/\/+$/, '')}/api/chat`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.model || 'qwen2.5:7b',
      stream: false,
      format: 'json',
      options: { temperature: 0.3 },
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(90_000),
  });

  if (!res.ok) {
    throw new Error(`Ollama returned ${res.status}`);
  }
  const payload = (await res.json()) as { message?: { content?: string } };
  const content = payload.message?.content;
  if (!content) throw new Error('Empty Ollama response');
  return extractJsonObject(content);
}

export async function checkOllamaHealth(baseUrl: string): Promise<{
  available: boolean;
  models: string[];
}> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/tags`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return { available: false, models: [] };
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return {
      available: true,
      models: (data.models ?? []).map((m) => m.name),
    };
  } catch {
    return { available: false, models: [] };
  }
}

/**
 * Hybrid Zero-Cost AI Director router:
 * 1. Gemini Free Tier (if hybrid-free mode & GEMINI_API_KEY configured)
 * 2. Local Offline Ollama (if reachable at ollamaBaseUrl)
 * 3. Returns data: null + provider: 'deterministic' so callers seamlessly run deterministic director
 */
export async function generateStructuredJson<T>(params: {
  settings: AppSettings;
  systemPrompt: string;
  userPrompt: string;
  videoFilePath?: string;
  validate: (raw: unknown) => T;
}): Promise<AiJsonResult<T>> {
  const { settings, systemPrompt, userPrompt, videoFilePath, validate } = params;
  const warnings: string[] = [];

  if (settings.aiProviderMode === 'hybrid-free' && settings.geminiApiKey.trim()) {
    try {
      const raw = await callGeminiJson({
        apiKey: settings.geminiApiKey.trim(),
        model: settings.geminiModel || 'gemini-2.5-flash',
        systemPrompt,
        userPrompt,
        videoFilePath,
      });
      return { data: validate(raw), provider: 'gemini' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`Gemini Free Tier skipped (${msg})`);
    }
  }

  try {
    const raw = await callOllamaJson({
      baseUrl: settings.ollamaBaseUrl || 'http://127.0.0.1:11434',
      model: settings.ollamaModel || 'qwen2.5:7b',
      systemPrompt,
      userPrompt,
    });
    return {
      data: validate(raw),
      provider: 'ollama',
      warning: warnings.length ? warnings.join('; ') : undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    warnings.push(`Ollama unavailable (${msg}); using deterministic director`);
  }

  return {
    data: null,
    provider: 'deterministic',
    warning: warnings.join('; '),
  };
}

export interface DirectorCreativePlan {
  hookSegmentIndex?: number;
  hookText?: string;
  highlightWords: string[];
  popTexts: Array<{
    segmentIndex: number;
    text: string;
    animation: 'spring-pop' | 'slide-up' | 'stamp';
  }>;
  preferredBgmAssetId?: string | null;
  transitionSfxAssetId?: string | null;
}

export function buildDirectorPrompt(params: {
  style: StyleBlueprint;
  segments: Array<{ index: number; startSec: number; endSec: number; text: string }>;
  availableBgm: Array<{ id: string; name: string; bpm?: number; mood?: string }>;
  availableSfx: Array<{ id: string; name: string; tags: string[] }>;
}): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = `You are the 88CUT Creative Video Director for Thai & English short-form and YouTube creators.
Return ONLY valid JSON matching this exact schema:
{
  "hookSegmentIndex": number (0-based index of the most engaging 2-3s line to use as a cold-open hook),
  "hookText": string (short punchy Thai/English hook overlay text, max 36 chars),
  "highlightWords": string[] (up to 12 key impactful words from the transcript to highlight in captions),
  "popTexts": [{ "segmentIndex": number, "text": string (short 2-4 word emphasis callout), "animation": "spring-pop" | "slide-up" | "stamp" }],
  "preferredBgmAssetId": string | null (MUST be an exact ID from availableBgm or null),
  "transitionSfxAssetId": string | null (MUST be an exact ID from availableSfx or null)
}
Never invent asset IDs that are not listed.`;

  const userPrompt = JSON.stringify(
    {
      styleName: params.style.name,
      styleDescription: params.style.description,
      aspectRatio: params.style.aspectRatio,
      segments: params.segments.slice(0, 60),
      availableBgm: params.availableBgm,
      availableSfx: params.availableSfx,
    },
    null,
    2,
  );

  return { systemPrompt, userPrompt };
}
