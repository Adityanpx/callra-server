import { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/AppError';

export const requireAdmin = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user?.isAdmin) {
    return next(new AppError('Admin access required', 403, 'FORBIDDEN'));
  }
  next();
};
