import { compileObsidianNote } from '../compiler';
import { buildMultipartFormData, utf8ToBase64 } from '../http';
import type { AssetBinary, CompileOptions, HttpTransport, PublishResult } from '../types';

export interface WordPressPublishOptions {
  wpUrl: string;
  username: string;
  appPassword: string;
  markdown: string;
  assets: AssetBinary[];
  defaultStatus?: 'draft' | 'publish';
  compileOptions?: CompileOptions;
  transport: HttpTransport;
}

export async function publishToWordPress(opts: WordPressPublishOptions): Promise<PublishResult> {
  const baseUrl = opts.wpUrl.trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('WordPress site URL is required.');
  if (!opts.username.trim() || !opts.appPassword.trim()) {
    throw new Error('WordPress username and Application Password are required.');
  }

  const basicAuth = utf8ToBase64(`${opts.username.trim()}:${opts.appPassword.trim()}`);
  const authHeaders = {
    Authorization: `Basic ${basicAuth}`,
  };

  // 1. Upload local assets to Media Library
  const assetUrlMap: Record<string, string> = {};
  for (const asset of opts.assets) {
    const mp = buildMultipartFormData({
      fileFieldName: 'file',
      filename: asset.filename,
      mimeType: asset.mimeType,
      data: asset.data,
    });
    const mediaRes = await opts.transport({
      url: `${baseUrl}/wp-json/wp/v2/media`,
      method: 'POST',
      headers: authHeaders,
      contentType: mp.contentType,
      body: mp.body,
    });
    if (mediaRes.status < 200 || mediaRes.status >= 300) {
      throw new Error(`WordPress media upload failed (${mediaRes.status}): ${mediaRes.text.slice(0, 200)}`);
    }
    const sourceUrl = (mediaRes.json as { source_url?: string })?.source_url;
    if (sourceUrl) {
      assetUrlMap[asset.path] = sourceUrl;
      assetUrlMap[asset.filename] = sourceUrl;
    }
  }

  // 2. Compile note with uploaded URLs
  const compiled = compileObsidianNote(opts.markdown, {
    ...opts.compileOptions,
    assetUrlMap: { ...(opts.compileOptions?.assetUrlMap ?? {}), ...assetUrlMap },
  });

  const existingId =
    compiled.frontmatter.vaultpress_wp_id !== undefined &&
    compiled.frontmatter.vaultpress_wp_id !== null &&
    String(compiled.frontmatter.vaultpress_wp_id).trim() !== ''
      ? String(compiled.frontmatter.vaultpress_wp_id).trim()
      : '';

  const payload = {
    title: compiled.title,
    slug: compiled.slug,
    content: compiled.html,
    excerpt: compiled.excerpt || undefined,
    status: opts.defaultStatus ?? 'draft',
  };

  const targetUrl = existingId
    ? `${baseUrl}/wp-json/wp/v2/posts/${encodeURIComponent(existingId)}`
    : `${baseUrl}/wp-json/wp/v2/posts`;

  const res = await opts.transport({
    url: targetUrl,
    method: 'POST',
    headers: authHeaders,
    contentType: 'application/json',
    body: JSON.stringify(payload),
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`WordPress publish failed (${res.status}): ${res.text.slice(0, 200)}`);
  }

  const saved = res.json as { id?: number | string; link?: string };
  return {
    ok: true,
    provider: 'wordpress',
    mode: existingId ? 'updated' : 'created',
    remoteId: String(saved.id ?? existingId),
    url: String(saved.link ?? `${baseUrl}/?p=${saved.id ?? ''}`),
    publishedAt: new Date().toISOString(),
  };
}
