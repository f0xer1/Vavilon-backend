import { z } from 'zod';

export const COLLECTIONS = ['courses', 'blocks', 'items', 'events', 'settings', 'reading'] as const;
export const MAX_PUSH = 500;
export const MAX_PULL = 1000;

const MAX_RECORD_DATA_BYTES = 100 * 1024;
const CURSOR_PATTERN = /^\d{1,19}$/;

function fitsSizeLimit(data: Record<string, unknown>): boolean {
  return Buffer.byteLength(JSON.stringify(data)) <= MAX_RECORD_DATA_BYTES;
}

export const SyncRecordSchema = z.strictObject({
  collection: z.enum(COLLECTIONS),
  id: z.string().min(1).max(64),
  updatedAt: z.int().min(0),
  deletedAt: z.int().min(0).nullable(),
  data: z.record(z.string(), z.unknown()).refine(fitsSizeLimit),
});

export const SyncRequestSchema = z.strictObject({
  cursor: z.string().regex(CURSOR_PATTERN).nullable(),
  changes: z.array(SyncRecordSchema).max(MAX_PUSH),
});

export type SyncRecord = z.infer<typeof SyncRecordSchema>;
export type SyncRequest = z.infer<typeof SyncRequestSchema>;

export interface SyncResponse {
  cursor: string | null;
  changes: SyncRecord[];
  hasMore: boolean;
}
