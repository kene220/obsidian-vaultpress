import { compileObsidianNote } from '../compiler';
import {
  buildMultipartFormData,
  bytesToBase64Url,
  hexToBytes,
  utf8ToBase64,
} from '../http';
import type { AssetBinary, CompileOptions, HttpTransport, PublishResult } from '../types';

function base64UrlEncodeJson(obj: unknown): string {
  return utf8ToBase64(JSON.stringify(obj))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Signs a Ghost Admin API HS256 JWT using pure WebCrypto (desktop & mobile safe).
 * Admin API key format: `{id}:{hexSecret}`
 */
export async function signGhostAdminJwt(
  adminApiKey: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<string> {
  const parts = adminApiKey.trim().split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Invalid Ghost Admin API key format. Expected "id:secret".');
  }
  const [id, secretHex] = parts;
  const secretBytes = hexToBytes(secretHex);

  const headerB64 = base64UrlEncodeJson({ alg: 'HS256', typ: 'JWT', kid: id });
  const payloadB64 = base64UrlEncodeJson({
    iat: nowSec,
    exp: nowSec + 300,
    aud: '/admin/',
  });
  const signingInput = `${headerB64}.${payloadB64}`;

  const keyBuffer = secretBytes.buffer.slice(
    secretBytes.byteOffset,
    secretBytes.byteOffset + secretBytes.byteLength
  ) as ArrayBuffer;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(sigBuf))}`;
}

export interface GhostPublishOptions {
  ghostUrl: string;
  adminApiKey: string;
  markdown: string;
  assets: AssetBinary[];
  defaultStatus?: 'draft' | 'published';
  compileOptions?: CompileOptions;
  transport: HttpTransport;
}

export async function publishToGhost(opts: GhostPublishOptions): Promise<PublishResult> {
  const baseUrl = opts.ghostUrl.trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Ghost site URL is required.');

  const token = await signGhostAdminJwt(opts.adminApiKey);
  const authHeaders = {
    Authorization: `Ghost ${token}`,
    'Accept-Version': 'v5.0',
  };

  // 1. Upload local image assets first
  const assetUrlMap: Record<string, string> = {};
  for (const asset of opts.assets) {
    const mp = buildMultipartFormData({
      fileFieldName: 'file',
      filename: asset.filename,
      mimeType: asset.mimeType,
      data: asset.data,
      fields: { purpose: 'image' },
    });
    const uploadRes = await opts.transport({
      url: `${baseUrl}/ghost/api/admin/images/upload/`,
      method: 'POST',
      headers: authHeaders,
      contentType: mp.contentType,
      body: mp.body,
    });
    if (uploadRes.status < 200 || uploadRes.status >= 300) {
      throw new Error(`Ghost image upload failed (${uploadRes.status}): ${uploadRes.text.slice(0, 200)}`);
    }
    const uploaded = (uploadRes.json as { images?: Array<{ url?: string }> })?.images?.[0]?.url;
    if (uploaded) {
      assetUrlMap[asset.path] = uploaded;
      assetUrlMap[asset.filename] = uploaded;
    }
  }

  // 2. Compile note with uploaded image URLs
  const compiled = compileObsidianNote(opts.markdown, {
    ...opts.compileOptions,
    assetUrlMap: { ...(opts.compileOptions?.assetUrlMap ?? {}), ...assetUrlMap },
  });

  const existingId =
    typeof compiled.frontmatter.vaultpress_ghost_id === 'string'
      ? compiled.frontmatter.vaultpress_ghost_id.trim()
      : '';

  const postPayload = {
    title: compiled.title,
    slug: compiled.slug,
    html: compiled.html,
    custom_excerpt: compiled.excerpt || undefined,
    status: opts.defaultStatus ?? 'draft',
    tags: compiled.tags.map((name) => ({ name })),
  };

  if (existingId) {
    const getRes = await opts.transport({
      url: `${baseUrl}/ghost/api/admin/posts/${encodeURIComponent(existingId)}/`,
      method: 'GET',
      headers: authHeaders,
    });
    if (getRes.status === 200) {
      const existingPost = (getRes.json as { posts?: Array<{ updated_at?: string; status?: string }> })
        ?.posts?.[0];
      const putRes = await opts.transport({
        url: `${baseUrl}/ghost/api/admin/posts/${encodeURIComponent(existingId)}/?source=html`,
        method: 'PUT',
        headers: authHeaders,
        contentType: 'application/json',
        body: JSON.stringify({
          posts: [
            {
              ...postPayload,
              status: existingPost?.status ?? postPayload.status,
              updated_at: existingPost?.updated_at,
            },
          ],
        }),
      });
      if (putRes.status < 200 || putRes.status >= 300) {
        throw new Error(`Ghost update failed (${putRes.status}): ${putRes.text.slice(0, 200)}`);
      }
      const updated = (putRes.json as { posts?: Array<{ id?: string; url?: string }> })?.posts?.[0];
      return {
        ok: true,
        provider: 'ghost',
        mode: 'updated',
        remoteId: String(updated?.id ?? existingId),
        url: String(updated?.url ?? `${baseUrl}/${compiled.slug}/`),
        publishedAt: new Date().toISOString(),
      };
    }
  }

  const createRes = await opts.transport({
    url: `${baseUrl}/ghost/api/admin/posts/?source=html`,
    method: 'POST',
    headers: authHeaders,
    contentType: 'application/json',
    body: JSON.stringify({ posts: [postPayload] }),
  });
  if (createRes.status < 200 || createRes.status >= 300) {
    throw new Error(`Ghost publish failed (${createRes.status}): ${createRes.text.slice(0, 200)}`);
  }
  const created = (createRes.json as { posts?: Array<{ id?: string; url?: string }> })?.posts?.[0];
  return {
    ok: true,
    provider: 'ghost',
    mode: 'created',
    remoteId: String(created?.id ?? ''),
    url: String(created?.url ?? `${baseUrl}/${compiled.slug}/`),
    publishedAt: new Date().toISOString(),
  };
}
