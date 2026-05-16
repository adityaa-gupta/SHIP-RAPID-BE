import { Request, Response } from 'express';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import reportService from '../services/reportService';

function parseDateRange(q: Record<string, string>) {
  const to = q.to ? new Date(q.to) : new Date();
  to.setHours(23, 59, 59, 999);
  const from = q.from ? new Date(q.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  from.setHours(0, 0, 0, 0);
  return { from, to };
}

function resolveClientId(raw?: string): string | undefined {
  return raw && raw !== 'all' ? raw : undefined;
}

const handle = (name: string) => (error: unknown, res: Response) => {
  console.error(`[reports] ${name}:`, error);
  errorResponse(res, 'INTERNAL_SERVER_ERROR', 'Failed to fetch report data', null, 500);
};

export const getSummary = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const data = await reportService.getSummary(from, to, resolveClientId(req.query.clientId as string));
    successResponse(res, data);
  } catch (e) { handle('getSummary')(e, res); }
};

export const getOrdersOverTime = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const groupBy = reportService.resolveGroupBy(from, to, req.query.groupBy as string);
    const series  = await reportService.getOrdersOverTime(from, to, groupBy, resolveClientId(req.query.clientId as string));
    successResponse(res, { groupBy, series });
  } catch (e) { handle('getOrdersOverTime')(e, res); }
};

export const getClientActivity = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const limit = Math.min(20, Math.max(1, parseInt((req.query.limit as string) ?? '10', 10)));
    const data = await reportService.getClientActivity(from, to, limit);
    successResponse(res, data);
  } catch (e) { handle('getClientActivity')(e, res); }
};

export const getClientGrowth = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const groupBy = reportService.resolveGroupBy(from, to, req.query.groupBy as string);
    const series  = await reportService.getClientGrowth(from, to, groupBy);
    successResponse(res, { groupBy, series });
  } catch (e) { handle('getClientGrowth')(e, res); }
};

export const getClientStatusBreakdown = async (_req: Request, res: Response): Promise<void> => {
  try {
    const data = await reportService.getClientStatusBreakdown();
    successResponse(res, data);
  } catch (e) { handle('getClientStatusBreakdown')(e, res); }
};

export const getDeliveryRateTrend = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const groupBy = reportService.resolveGroupBy(from, to, req.query.groupBy as string);
    const series  = await reportService.getDeliveryRateTrend(from, to, groupBy, resolveClientId(req.query.clientId as string));
    successResponse(res, { groupBy, series });
  } catch (e) { handle('getDeliveryRateTrend')(e, res); }
};

export const getStatePerformance = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const limit = Math.min(20, Math.max(1, parseInt((req.query.limit as string) ?? '15', 10)));
    const data  = await reportService.getStatePerformance(from, to, resolveClientId(req.query.clientId as string), limit);
    successResponse(res, data);
  } catch (e) { handle('getStatePerformance')(e, res); }
};

export const getStatusFunnel = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const data = await reportService.getStatusFunnel(from, to, resolveClientId(req.query.clientId as string));
    successResponse(res, data);
  } catch (e) { handle('getStatusFunnel')(e, res); }
};

export const getAdminVsClient = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const groupBy = reportService.resolveGroupBy(from, to, req.query.groupBy as string);
    const series  = await reportService.getAdminVsClient(from, to, groupBy, resolveClientId(req.query.clientId as string));
    successResponse(res, { groupBy, series });
  } catch (e) { handle('getAdminVsClient')(e, res); }
};

export const getWeeklyPattern = async (req: Request, res: Response): Promise<void> => {
  try {
    const { from, to } = parseDateRange(req.query as Record<string, string>);
    const data = await reportService.getWeeklyPattern(from, to, resolveClientId(req.query.clientId as string));
    successResponse(res, data);
  } catch (e) { handle('getWeeklyPattern')(e, res); }
};
