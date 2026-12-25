import { describe, expect, it } from 'vitest';
import { parseNote, slugify, upsertFrontmatterFields } from '../src/core/frontmatter';

describe('frontmatter parser and updater', () => {
  it('parses frontmatter scalars, arrays, and body cleanly', () => {
    const md = [
      '---',
      'title: "My Obsidian Post"',
      'tags:',
      '  - design',
      '  - indie',
      'draft: false',
      'views: 42',
      '---',
      '# Hello',
      '',
      'Body content.',
    ].join('\n');

    const parsed = parseNote(md);
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.frontmatter.title).toBe('My Obsidian Post');
    expect(parsed.frontmatter.tags).toEqual(['design', 'indie']);
    expect(parsed.frontmatter.draft).toBe(false);
    expect(parsed.frontmatter.views).toBe(42);
    expect(parsed.body).toBe('# Hello\n\nBody content.');
  });

  it('upserts publish metadata idempotently without losing existing keys', () => {
    const raw = '---\ntitle: Hello\nauthor: Alex\n---\nSome text.\n';
    const once = upsertFrontmatterFields(raw, {
      vaultpress_ghost_id: 'ghost_123',
      vaultpress_url: 'https://blog.test/hello/',
    });
    expect(once).toContain('title: Hello');
    expect(once).toContain('author: Alex');
    expect(once).toContain('vaultpress_ghost_id: ghost_123');
    expect(once).toContain('Some text.');

    const twice = upsertFrontmatterFields(once, {
      vaultpress_ghost_id: 'ghost_123',
      vaultpress_url: 'https://blog.test/hello-v2/',
    });
    expect(twice.match(/vaultpress_ghost_id:/g)?.length).toBe(1);
    expect(twice).toContain('https://blog.test/hello-v2/');
  });

  it('adds frontmatter when note has none and slugifies cleanly', () => {
    const updated = upsertFrontmatterFields('Just body.', { vaultpress_wp_id: 99 });
    expect(updated).toBe('---\nvaultpress_wp_id: 99\n---\nJust body.');
    expect(slugify("Builder's Guide: Tailwind v4!")).toBe('builders-guide-tailwind-v4');
  });
});
