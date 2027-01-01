import { getSettings } from './db';

export async function sendQueueWebhook(params: {
  title: string;
  description: string;
  status: 'success' | 'error' | 'info';
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
}): Promise<void> {
  const settings = getSettings();
  const url = settings.webhookUrl.trim();
  if (!url) return;

  const color =
    params.status === 'success'
      ? 0x30d158
      : params.status === 'error'
        ? 0xff453a
        : 0x0a84ff;

  const payload = {
    username: '88CUT Studio',
    content: `**${params.title}** — ${params.description}`,
    embeds: [
      {
        title: params.title,
        description: params.description,
        color,
        fields: params.fields ?? [],
        timestamp: new Date().toISOString(),
      },
    ],
  };

  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    console.warn('[88CUT] Webhook delivery failed:', err);
  }
}
