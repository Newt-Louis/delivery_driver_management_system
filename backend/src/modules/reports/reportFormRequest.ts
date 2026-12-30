import { ReceivingUnit, type ReceivingUnit as ReceivingUnitCode } from '../../domain/unitCodes';
import { helperFunctions } from '../../helperFunction';
import type { ReportQuery, ReportRange } from './reportTypes';

export class ReportRequestError extends Error {
  statusCode = 400;

  constructor(message: string) {
    super(message);
  }
}

function parseReceivingUnit(value: unknown): ReceivingUnitCode | undefined {
  const input = helperFunctions.stringValue(value);
  if (!input) return undefined;
  return input.trim().toUpperCase() as ReceivingUnitCode;
}

function parseDateRange(query: Record<string, unknown>): ReportRange {
  const from = helperFunctions.stringValue(query.from);
  const to = helperFunctions.stringValue(query.to);
  const gte = from ? helperFunctions.parseDate(from) : new Date(Date.now() - 30 * 86400_000);
  const lte = to ? helperFunctions.parseDate(to, true) : new Date();

  if (!gte) throw new ReportRequestError('Ngày bắt đầu không hợp lệ.');
  if (!lte) throw new ReportRequestError('Ngày kết thúc không hợp lệ.');
  if (gte.getTime() > lte.getTime()) {
    throw new ReportRequestError('Ngày bắt đầu không được sau ngày kết thúc.');
  }

  return { gte, lte };
}

function parseReportQuery(query: Record<string, unknown>): ReportQuery {
  return {
    range: parseDateRange(query),
    unit: parseReceivingUnit(query.unit),
  };
}

export const ReportFormRequest = {
  parseReportQuery,
};
