import { Request, Response, NextFunction } from 'express';
import getRawBody from 'raw-body';

// Middleware, um den Raw-Body zu puffern (für HMAC-Checks).
export const rawBodyBuffer = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.readable) {
      const buf = await getRawBody(req);
      (req as any).rawBody = buf;
      // Setze body für json parsing kompatibel
      req.body = JSON.parse(buf.toString() || '{}');
    }
    next();
  } catch (err) {
    res.status(400).json({ error: 'invalid_body' });
  }
};
