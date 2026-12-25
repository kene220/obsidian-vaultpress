import { describe, expect, it } from 'vitest';
import {
  activateLicense,
  createEmptyLicenseState,
  isProActive,
  verifyLicenseWithOfflineGrace,
} from '../src/core/license';
import { publishToGhost, signGhostAdminJwt } from '../src/core/publishers/ghost';
import { publishToGitHubSsg } from '../src/core/publishers/github-ssg';
import { publishToWordPress } from '../src/core/publishers/wordpress';
import type { HttpRequest, HttpResponse, HttpTransport } from '../src/core/types';

function okJson(json: unknown, status = 200): HttpResponse {
  return { status, json, text: JSON.stringify(json), headers: {} };
}

describe('VaultPress publishers & license client', () => {
  it('signs Ghost HS256 JWTs and performs idempotent create vs update with asset upload', async () => {
    const jwt = await signGhostAdminJwt('64a1b2:00112233445566778899aabbccddeeff', 1700000000);
    expect(jwt.split('.')).toHaveLength(3);

    const calls: HttpRequest[] = [];
    const transport: HttpTransport = async (req) => {
      calls.push(req);
      if (req.url.includes('/images/upload/')) {
        return okJson({ images: [{ url: 'https://ghost.test/content/images/hero.png' }] }, 201);
      }
      if (req.method === 'POST' && req.url.includes('/posts/')) {
        return okJson({ posts: [{ id: 'g_1', url: 'https://ghost.test/my-post/' }] }, 201);
      }
      if (req.method === 'GET' && req.url.includes('/posts/g_1/')) {
        return okJson({ posts: [{ id: 'g_1', updated_at: '2026-01-01T00:00:00.000Z', status: 'draft' }] });
      }
      if (req.method === 'PUT' && req.url.includes('/posts/g_1/')) {
        return okJson({ posts: [{ id: 'g_1', url: 'https://ghost.test/my-post/' }] });
      }
      return okJson({}, 404);
    };

    const created = await publishToGhost({
      ghostUrl: 'https://ghost.test',
      adminApiKey: '64a1b2:00112233445566778899aabbccddeeff',
      markdown: '# My Post\n\n![[hero.png]]',
      assets: [
        {
          path: 'hero.png',
          filename: 'hero.png',
          mimeType: 'image/png',
          data: new Uint8Array([1, 2, 3]),
        },
      ],
      transport,
    });
    expect(created.mode).toBe('created');
    expect(created.remoteId).toBe('g_1');
    expect(String(calls[1].body)).toContain('https://ghost.test/content/images/hero.png');

    const updated = await publishToGhost({
      ghostUrl: 'https://ghost.test',
      adminApiKey: '64a1b2:00112233445566778899aabbccddeeff',
      markdown: '---\nvaultpress_ghost_id: g_1\n---\n# My Post Updated',
      assets: [],
      transport,
    });
    expect(updated.mode).toBe('updated');
    expect(calls.some((c) => c.method === 'PUT' && c.url.includes('/posts/g_1/'))).toBe(true);
  });

  it('publishes and updates WordPress posts with media upload', async () => {
    const calls: HttpRequest[] = [];
    const transport: HttpTransport = async (req) => {
      calls.push(req);
      if (req.url.endsWith('/wp/v2/media')) {
        return okJson({ source_url: 'https://wp.test/uploads/pic.png' }, 201);
      }
      if (req.url.endsWith('/wp/v2/posts')) {
        return okJson({ id: 77, link: 'https://wp.test/hello/' }, 201);
      }
      if (req.url.endsWith('/wp/v2/posts/77')) {
        return okJson({ id: 77, link: 'https://wp.test/hello-updated/' });
      }
      return okJson({}, 404);
    };

    const created = await publishToWordPress({
      wpUrl: 'https://wp.test',
      username: 'editor',
      appPassword: 'abcd efgh ijkl',
      markdown: '# Hello WP\n\n![[pic.png]]',
      assets: [
        { path: 'pic.png', filename: 'pic.png', mimeType: 'image/png', data: new Uint8Array([9, 8]) },
      ],
      transport,
    });
    expect(created.mode).toBe('created');
    expect(created.remoteId).toBe('77');

    const updated = await publishToWordPress({
      wpUrl: 'https://wp.test',
      username: 'editor',
      appPassword: 'abcd efgh ijkl',
      markdown: '---\nvaultpress_wp_id: 77\n---\n# Hello WP v2',
      assets: [],
      transport,
    });
    expect(updated.mode).toBe('updated');
    expect(calls[calls.length - 1].url).toBe('https://wp.test/wp-json/wp/v2/posts/77');
  });

  it('opens an Astro/Hugo GitHub PR with uploaded assets and clean markdown', async () => {
    const transport: HttpTransport = async (req) => {
      if (req.url.includes('/git/ref/heads/main')) {
        return okJson({ object: { sha: 'abc123' } });
      }
      if (req.url.endsWith('/git/refs') && req.method === 'POST') {
        return okJson({ ref: 'refs/heads/vaultpress/test' }, 201);
      }
      if (req.url.includes('/contents/') && req.method === 'GET') {
        return okJson({}, 404);
      }
      if (req.url.includes('/contents/') && req.method === 'PUT') {
        return okJson({ content: { path: 'ok' } }, 201);
      }
      if (req.url.endsWith('/pulls') && req.method === 'POST') {
        return okJson({ number: 12, html_url: 'https://github.com/acme/blog/pull/12' }, 201);
      }
      return okJson({}, 404);
    };

    const res = await publishToGitHubSsg({
      owner: 'acme',
      repo: 'blog',
      token: 'github_pat_test',
      markdown: '# Astro Post\n\n![[cover.png]]',
      assets: [
        { path: 'cover.png', filename: 'cover.png', mimeType: 'image/png', data: new Uint8Array([1, 2]) },
      ],
      transport,
    });
    expect(res.ok).toBe(true);
    expect(res.remoteId).toBe('12');
    expect(res.url).toBe('https://github.com/acme/blog/pull/12');
  });

  it('activates VaultPress Pro license and honors 14-day offline grace on network failure', async () => {
    const initial = createEmptyLicenseState();
    const act = await activateLicense(
      'vp-1234-5678',
      initial,
      'Obsidian Test',
      (async () =>
        new Response(
          JSON.stringify({
            valid: true,
            planTier: 'solo',
            offlineGrant: 'grant_abc',
            graceDays: 14,
            devicesUsed: 1,
            maxDevices: 3,
          })
        )) as typeof fetch
    );
    expect(act.ok).toBe(true);
    if (!act.ok) return;
    expect(isProActive(act.state)).toBe(true);

    // Offline verify keeps Pro active within 14-day grace window
    const offline = await verifyLicenseWithOfflineGrace(
      act.state,
      (async () => {
        throw new Error('offline');
      }) as typeof fetch
    );
    expect(offline.valid).toBe(true);
    expect(offline.offline).toBe(true);

    // Server revocation immediately deactivates Pro
    const revoked = await verifyLicenseWithOfflineGrace(
      act.state,
      (async () => new Response(JSON.stringify({ valid: false, error: 'License is refunded' }), { status: 403 })) as typeof fetch
    );
    expect(revoked.valid).toBe(false);
    expect(isProActive(revoked.state)).toBe(false);
  });
});
