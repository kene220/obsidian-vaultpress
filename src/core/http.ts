import type { HttpRequest, HttpResponse, HttpTransport } from './types';

export interface ObsidianRequestUrlParam {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | ArrayBuffer;
  contentType?: string;
  throw?: boolean;
}

export interface ObsidianRequestUrlResponse {
  status: number;
  text: string;
  json: unknown;
  headers: Record<string, string>;
}

export function createObsidianTransport(
  requestUrlFn: (param: ObsidianRequestUrlParam) => Promise<ObsidianRequestUrlResponse>
): HttpTransport {
  return async (req: HttpRequest): Promise<HttpResponse> => {
    const res = await requestUrlFn({
      url: req.url,
      method: req.method,
      headers: req.headers,
      body: req.body,
      contentType: req.contentType,
      throw: false,
    });
    return {
      status: res.status,
      text: res.text,
      json: res.json,
      headers: res.headers ?? {},
    };
  };
}

export function utf8ToBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  return bytesToBase64(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function inferMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'application/octet-stream';
}

export function buildMultipartFormData(parts: {
  fileFieldName: string;
  filename: string;
  mimeType: string;
  data: Uint8Array;
  fields?: Record<string, string>;
}): { contentType: string; body: ArrayBuffer } {
  const boundary = `----VaultPressBoundary${Math.random().toString(16).slice(2)}`;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];

  for (const [k, v] of Object.entries(parts.fields ?? {})) {
    chunks.push(
      enc.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`
      )
    );
  }

  const safeFilename = parts.filename.replace(/["\r\n]/g, '_');
  chunks.push(
    enc.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="${parts.fileFieldName}"; filename="${safeFilename}"\r\nContent-Type: ${parts.mimeType}\r\n\r\n`
    )
  );
  chunks.push(parts.data);
  chunks.push(enc.encode(`\r\n--${boundary}--\r\n`));

  const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }

  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: merged.buffer.slice(merged.byteOffset, merged.byteOffset + merged.byteLength),
  };
}
