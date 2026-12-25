import { describe, expect, it } from 'vitest';
import { compileCleanMarkdown, compileObsidianNote } from '../src/core/compiler';

describe('VaultPress Obsidian compiler', () => {
  it('strips comments, resolves wikilinks, renders callouts, highlights, tables, and embeds', () => {
    const md = [
      '---',
      'title: Launch Note',
      'tags: [obsidian, newsletter]',
      '---',
      '%%secret draft comment%%',
      '',
      'Read [[Other Note|our guide]] and note ==this key point==.',
      '',
      '> [!tip] Pro Tip',
      '> Always test your [[Checklist]] before shipping.',
      '',
      '![[hero.png|500]]',
      '![Diagram](./images/flow.webp)',
      '',
      '| Feature | Free |',
      '| --- | --- |',
      '| HTML Copy | Yes |',
      '',
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '```ts',
      'const keep = "%%inside code%%";',
      '```',
    ].join('\n');

    const res = compileObsidianNote(md, {
      wikilinkMode: 'slug-link',
      siteBaseUrl: 'https://blog.veylunex.com',
      mermaidMode: 'mermaid-ink',
      assetUrlMap: {
        'hero.png': 'https://cdn.veylunex.com/hero.png',
        'images/flow.webp': 'https://cdn.veylunex.com/flow.webp',
      },
    });

    expect(res.title).toBe('Launch Note');
    expect(res.slug).toBe('launch-note');
    expect(res.tags).toEqual(['obsidian', 'newsletter']);
    expect(res.assets).toHaveLength(2);
    expect(res.assets[0].width).toBe(500);

    // Comment stripped outside code, preserved inside code
    expect(res.html).not.toContain('secret draft comment');
    expect(res.html).toContain('%%inside code%%');

    // Wikilink + highlight + callout + images + table + mermaid
    expect(res.html).toContain('href="https://blog.veylunex.com/other-note"');
    expect(res.html).toContain('>our guide</a>');
    expect(res.html).toContain('<mark style="');
    expect(res.html).toContain('data-callout="tip"');
    expect(res.html).toContain('src="https://cdn.veylunex.com/hero.png"');
    expect(res.html).toContain('width:500px;');
    expect(res.html).toContain('src="https://cdn.veylunex.com/flow.webp"');
    expect(res.html).toContain('<table style=');
    expect(res.html).toContain('https://mermaid.ink/svg/');

    // Raw HTML injection escaped
    const xss = compileObsidianNote('<script>alert(1)</script>');
    expect(xss.html).not.toContain('<script>');
    expect(xss.html).toContain('&lt;script&gt;');
  });

  it('produces clean standard Markdown for Astro/Hugo SSG and supports code-block mermaid mode', () => {
    const md = 'See [[Alpha Page]] and ![[shot.png]]. %%hidden%%\n\n```mermaid\ngraph LR; X-->Y;\n```';
    const clean = compileCleanMarkdown(md, {
      wikilinkMode: 'plain',
      markdownAssetBasePath: '/images/posts',
    });
    expect(clean).toBe('See Alpha Page and ![shot](/images/posts/shot.png). \n\n```mermaid\ngraph LR; X-->Y;\n```');

    const blockHtml = compileObsidianNote(md, { mermaidMode: 'code-block' }).html;
    expect(blockHtml).toContain('<pre class="mermaid">');
  });
});
