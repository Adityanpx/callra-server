import { Request, Response } from 'express';
import * as analyticsService from './analytics.service';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/response';

export const getSummary = asyncHandler(async (req: Request, res: Response) => {
  const summary = await analyticsService.getSummary(req.user!.userId);
  sendSuccess(res, { summary });
});

export const getDailyCallTrend = asyncHandler(async (req: Request, res: Response) => {
  const trend = await analyticsService.getDailyCallTrend(req.user!.userId);
  sendSuccess(res, { trend });
});

export const getTopNumbers = asyncHandler(async (req: Request, res: Response) => {
  const { limit } = req.query;
  const numbers = await analyticsService.getTopNumbers(
    req.user!.userId,
    limit ? parseInt(limit as string, 10) : 10
  );
  sendSuccess(res, { numbers });
});

export const getPeakHours = asyncHandler(async (req: Request, res: Response) => {
  const hours = await analyticsService.getPeakHours(req.user!.userId);
  sendSuccess(res, { hours });
});

export const getCostBreakdown = asyncHandler(async (req: Request, res: Response) => {
  const breakdown = await analyticsService.getCostBreakdown(req.user!.userId);
  sendSuccess(res, { breakdown });
});

export const getDailySMSTrend = asyncHandler(async (req: Request, res: Response) => {
  const trend = await analyticsService.getDailySMSTrend(req.user!.userId);
  sendSuccess(res, { trend });
});
