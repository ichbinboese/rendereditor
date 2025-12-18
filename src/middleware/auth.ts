import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import crypto from 'crypto';

export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const token = auth.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  // Fallback: statisches Token (API_TOKEN), nur für Dev
  if (config.auth.apiToken && token === config.auth.apiToken) {
    (req as any).user = { token, type: 'static' };
    return next();
  }

  if (!config.auth.jwtSecret) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  try {
    const decoded = jwt.verify(token, config.auth.jwtSecret, {
      audience: config.auth.jwtAudience,
      issuer: config.auth.jwtIssuer
    });
    (req as any).user = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'unauthorized' });
  }
};

export const verifyHmac = (req: Request, res: Response, next: NextFunction) => {
  if (!config.webhook.secret) {
    return res.status(500).json({ error: 'webhook_secret_not_set' });
  }
  const sigHeader = req.headers['x-signature'];
  const tsHeader = req.headers['x-timestamp'];
  if (!sigHeader || !tsHeader) {
    return res.status(401).json({ error: 'missing_signature' });
  }
  const timestamp = Number(tsHeader);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) {
    return res.status(401).json({ error: 'timestamp_invalid' });
  }
  const raw = (req as any).rawBody;
  if (!raw || !(raw instanceof Buffer)) {
    return res.status(400).json({ error: 'raw_body_missing' });
  }
  const hmac = crypto.createHmac('sha256', config.webhook.secret).update(raw).digest('hex');
  const expected = typeof sigHeader === 'string' && sigHeader.startsWith('sha256=') ? sigHeader.slice(7) : '';
  const valid =
    expected.length === hmac.length && crypto.timingSafeEqual(Buffer.from(hmac, 'hex'), Buffer.from(expected, 'hex'));
  if (!valid) {
    return res.status(401).json({ error: 'signature_invalid' });
  }
  return next();
};
