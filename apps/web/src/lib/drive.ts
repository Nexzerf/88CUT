import fs from 'node:fs';
import { google } from 'googleapis';
import { getSettings } from './db';
import type { AppSettings } from '@/types/timeline';

export interface DriveCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderId: string;
}

export function resolveDriveCredentials(override?: Partial<AppSettings>): DriveCredentials {
  const s = getSettings();
  return {
    clientId: (override?.googleClientId ?? s.googleClientId).trim(),
    clientSecret: (override?.googleClientSecret ?? s.googleClientSecret).trim(),
    refreshToken: (override?.googleRefreshToken ?? s.googleRefreshToken).trim(),
    folderId: (override?.googleDriveFolderId ?? s.googleDriveFolderId).trim(),
  };
}

export function isDriveConfigured(override?: Partial<AppSettings>): boolean {
  const c = resolveDriveCredentials(override);
  return Boolean(c.clientId && c.clientSecret && c.refreshToken);
}

function createDriveClient(creds: DriveCredentials) {
  if (!creds.clientId || !creds.clientSecret || !creds.refreshToken) {
    throw new Error(
      'Google Drive OAuth2 credentials incomplete (require Client ID, Client Secret, and Refresh Token).',
    );
  }
  const oauth2 = new google.auth.OAuth2(creds.clientId, creds.clientSecret);
  oauth2.setCredentials({ refresh_token: creds.refreshToken });
  return google.drive({ version: 'v3', auth: oauth2 });
}

export async function testDriveConnection(override?: Partial<AppSettings>): Promise<{
  ok: boolean;
  email?: string;
  folderName?: string;
  error?: string;
}> {
  try {
    const creds = resolveDriveCredentials(override);
    const drive = createDriveClient(creds);

    const about = await drive.about.get({ fields: 'user(emailAddress,displayName)' });
    const email = about.data.user?.emailAddress ?? undefined;

    let folderName: string | undefined;
    if (creds.folderId) {
      const folder = await drive.files.get({
        fileId: creds.folderId,
        fields: 'id,name,mimeType',
      });
      folderName = folder.data.name ?? undefined;
    }

    return { ok: true, email, folderName };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Google Drive connection failed',
    };
  }
}

export async function uploadFileToDrive(params: {
  filePath: string;
  fileName: string;
  mimeType: string;
  onProgress?: (percent: number) => void;
}): Promise<{ fileId: string; webViewLink: string }> {
  const creds = resolveDriveCredentials();
  const drive = createDriveClient(creds);
  const stat = fs.statSync(params.filePath);
  const totalBytes = Math.max(1, stat.size);

  let uploadedBytes = 0;
  const readStream = fs.createReadStream(params.filePath);
  readStream.on('data', (chunk: string | Buffer) => {
    uploadedBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
    const pct = Math.min(99, Math.round((uploadedBytes / totalBytes) * 100));
    params.onProgress?.(pct);
  });

  const res = await drive.files.create(
    {
      requestBody: {
        name: params.fileName,
        parents: creds.folderId ? [creds.folderId] : undefined,
      },
      media: {
        mimeType: params.mimeType,
        body: readStream,
      },
      fields: 'id, webViewLink',
    },
    {
      onUploadProgress: (evt) => {
        if (evt.bytesRead) {
          const pct = Math.min(99, Math.round((evt.bytesRead / totalBytes) * 100));
          params.onProgress?.(pct);
        }
      },
    },
  );

  params.onProgress?.(100);
  const fileId = res.data.id;
  if (!fileId) {
    throw new Error('Google Drive upload did not return a file ID');
  }
  const webViewLink = res.data.webViewLink || `https://drive.google.com/file/d/${fileId}/view`;
  return { fileId, webViewLink };
}
