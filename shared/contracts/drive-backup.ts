import { z } from 'zod';
import type { BackupReply } from './backup';

export type DriveAction = 'connect' | 'connect-test' | 'disconnect' | 'refresh' | 'upload';
const driveCopySchema = z.object({ id: z.string(), name: z.string(), modifiedUtcMs: z.number() });
export type DriveCopy = z.infer<typeof driveCopySchema>;
export const driveStatusSchema = z.object({
  ready: z.boolean(),
  bundled: z.boolean(),
  canImportClient: z.boolean(),
  listChecked: z.boolean(),
  online: z.boolean(),
  connected: z.boolean(),
  phase: z.enum([
    'idle',
    'choosing-client',
    'connecting',
    'disconnecting',
    'uploading',
    'listing',
    'downloading',
  ]),
  error: z.string().nullable(),
  lastUploadUtcMs: z.number().nullable(),
  files: z.array(driveCopySchema),
  newerCopy: driveCopySchema.nullable(),
});
export type DriveStatus = z.infer<typeof driveStatusSchema>;

export interface DriveBackupAPI {
  status: () => Promise<DriveStatus>;
  action: (action: DriveAction) => Promise<void>;
  inspect: (id: string) => Promise<BackupReply>;
  dismissCopy: (id: string, modifiedUtcMs: number) => Promise<void>;
  subscribe: (listener: (status: DriveStatus) => void) => () => void;
}
