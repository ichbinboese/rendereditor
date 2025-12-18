import { Request, Response, NextFunction } from 'express';

type Validator = (req: Request) => string | null;

export const validate = (...validators: Validator[]) => (req: Request, res: Response, next: NextFunction) => {
  for (const check of validators) {
    const error = check(req);
    if (error) {
      return res.status(400).json({ error });
    }
  }
  next();
};

export const requireNumberParam = (param: string) => (req: Request) => {
  const value = Number((req.params as any)[param]);
  return Number.isNaN(value) ? `invalid_${param}` : null;
};

export const requireBodyField = (field: string) => (req: Request) => {
  return req.body && req.body[field] !== undefined ? null : `${field}_required`;
};
