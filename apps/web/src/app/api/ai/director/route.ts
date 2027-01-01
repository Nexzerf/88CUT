import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const RequestSchema = z.object({
  geminiApiKey: z.string().optional(),
  model: z.string().optional(),
  projectName: z.string().default('88CUT Video'),
  styleName: z.string().default('CAMT CMU'),
  scriptText: z.string().optional(),
  audioBase64: z.string().optional(),
  audioMimeType: z.string().optional(),
  segmentCount: z.number().int().min(1).max(60).default(4),
  durationSec: z.number().positive().default(15),
});

const ResponsePlanSchema = z.object({
  hookText: z.string().default(''),
  captions: z
    .array(
      z.object({
        startSec: z.number().nonnegative(),
        endSec: z.number().positive(),
        text: z.string().min(1),
        highlightWords: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  chapterPills: z
    .array(
      z.object({
        atSec: z.number().nonnegative(),
        text: z.string().min(1),
      }),
    )
    .default([]),
  stickers: z
    .array(
      z.object({
        atSec: z.number().nonnegative(),
        emoji: z.string().min(1),
        reason: z.string().default(''),
      }),
    )
    .default([]),
});

export async function POST(req: NextRequest) {
  try {
    const body = RequestSchema.parse(await req.json());
    const apiKey = (body.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();

    if (!apiKey) {
      return NextResponse.json({
        provider: 'local-smart',
        plan: null,
        note: 'No Gemini API key configured; using built-in smart Thai director.',
      });
    }

    const ai = new GoogleGenAI({ apiKey });
    const model = body.model || process.env.GEMINI_MODEL || 'gemini-2.5-flash';

    const promptText = `You are the 88CUT AI Video Director for short-form Thai social videos (style: ${body.styleName}).
Project: "${body.projectName}" · Total duration: ${body.durationSec.toFixed(1)}s.
${body.scriptText ? `User script / transcript:\n${body.scriptText}\n` : ''}
${body.audioBase64 ? 'Listen carefully to the attached Thai/English speech audio and transcribe it accurately in natural Thai.' : 'Generate punchy, well-paced Thai short-form captions and creative callouts.'}

Return STRICT JSON only matching this exact structure:
{
  "hookText": "Short catchy Thai opening hook title (max 34 chars)",
  "captions": [
    {
      "startSec": 0.0,
      "endSec": 2.4,
      "text": "Natural Thai caption line (short 4-7 words per line)",
      "highlightWords": ["keyWord"]
    }
  ],
  "chapterPills": [
    { "atSec": 1.0, "text": "#1 หัวข้อสั้นๆ" }
  ],
  "stickers": [
    { "atSec": 1.5, "emoji": "🔥", "reason": "emphasis" }
  ]
}

Rules:
- Timestamps must be within [0, ${body.durationSec.toFixed(1)}] and strictly increasing.
- Keep Thai spelling accurate and natural for TikTok/Reels (CAMT CMU student/creator tone).
- Suggest 2-5 expressive emojis/stickers matching the spoken meaning (e.g. 🔥 🎓 💡 ⚡ ✨ 💯 🚀 👀 ✅ 📌).
- Suggest 1-3 short chapter pills (max 24 chars each).`;

    const contents: Array<Record<string, unknown>> = [];
    if (body.audioBase64) {
      contents.push({
        inlineData: {
          mimeType: body.audioMimeType || 'audio/wav',
          data: body.audioBase64,
        },
      });
    }
    contents.push({ text: promptText });

    const result = await ai.models.generateContent({
      model,
      contents: contents as never,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.35,
      },
    });

    const rawText = (result.text ?? '').trim();
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = ResponsePlanSchema.parse(JSON.parse(cleaned));

    return NextResponse.json({
      provider: 'gemini-free',
      plan: parsed,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI Director error';
    return NextResponse.json(
      {
        provider: 'local-smart',
        plan: null,
        warning: message,
      },
      { status: 200 },
    );
  }
}
