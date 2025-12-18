import crypto from 'crypto';
import { config } from './config';

type RenderCompletePayload = {
  orderId: string;
  lineItemId: string;
  projectId: number;
  renderJobId: number;
  pdfUri: string;
  status: 'succeeded' | 'failed';
  timestamp: number;
};

// Sends an outbound webhook (render complete) with HMAC signature.
// If webhook URL or secret are not set, it is a no-op.
export const sendRenderCompleteWebhook = async (payload: Omit<RenderCompletePayload, 'timestamp'>) => {
  const url = config.webhook.shopwareUrl;
  const secret = config.webhook.secret;
  if (!url || !secret) {
    return;
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ ...payload, timestamp });
  const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
  const headers = {
    'Content-Type': 'application/json',
    'X-Signature': `sha256=${sig}`,
    'X-Timestamp': String(timestamp)
  };

  const fetchFn: any = (global as any).fetch;
  if (!fetchFn) {
    return;
  }

  const sendOnce = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.webhook.timeoutMs || 5000);
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal
      });
      clearTimeout(timeout);
      if (!res.ok) {
        throw new Error(`webhook_failed_${res.status}`);
      }
      return true;
    } catch (err) {
      clearTimeout(timeout);
      return false;
    }
  };

  const maxAttempts = 3;
  const baseDelay = 1000;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ok = await sendOnce();
    if (ok) return;
    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, baseDelay * attempt));
    }
  }
  // eslint-disable-next-line no-console
  console.warn('Webhook send failed after retries');
};
