import { parseNote, slugify } from './frontmatter';
import type { CompiledNote, CompileOptions, ExtractedAsset } from './types';

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

const CALLOUT_STYLES: Record<string, { label: string; border: string; bg: string; title: string }> = {
  note: { label: 'Note', border: '#3b82f6', bg: '#eff6ff', title: '#1d4ed8' },
  info: { label: 'Info', border: '#0ea5e9', bg: '#f0f9ff', title: '#0369a1' },
  tip: { label: 'Tip', border: '#10b981', bg: '#ecfdf5', title: '#047857' },
  hint: { label: 'Hint', border: '#10b981', bg: '#ecfdf5', title: '#047857' },
  important: { label: 'Important', border: '#8b5cf6', bg: '#f5f3ff', title: '#6d28d9' },
  warning: { label: 'Warning', border: '#f59e0b', bg: '#fffbeb', title: '#b45309' },
  caution: { label: 'Caution', border: '#ef4444', bg: '#fef2f2', title: '#b91c1c' },
  danger: { label: 'Danger', border: '#ef4444', bg: '#fef2f2', title: '#b91c1c' },
  quote: { label: 'Quote', border: '#64748b', bg: '#f8fafc', title: '#334155' },
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function utf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : '';
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function getBasename(filePath: string): string {
  const cleaned = filePath.replace(/\\/g, '/').split('#')[0].split('?')[0];
  const parts = cleaned.split('/');
  return parts[parts.length - 1] || cleaned;
}

export function stripObsidianComments(markdown: string): string {
  // Preserve fenced code blocks so `%%` inside code is untouched.
  const segments = markdown.split(/(```[\s\S]*?```)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      return seg.replace(/%%[\s\S]*?%%/g, '');
    })
    .join('');
}

function extractTagsFromNote(body: string, frontmatterTags: unknown): string[] {
  const out = new Set<string>();
  if (Array.isArray(frontmatterTags)) {
    for (const t of frontmatterTags) {
      if (typeof t === 'string' && t.trim()) out.add(t.trim().replace(/^#/, ''));
    }
  } else if (typeof frontmatterTags === 'string' && frontmatterTags.trim()) {
    for (const t of frontmatterTags.split(/[,\s]+/)) {
      if (t.trim()) out.add(t.trim().replace(/^#/, ''));
    }
  }
  const withoutCode = body.replace(/```[\s\S]*?```/g, '');
  const tagMatches = withoutCode.matchAll(/(^|\s)#([A-Za-z][A-Za-z0-9_/-]*)/g);
  for (const m of tagMatches) {
    out.add(m[2]);
  }
  return Array.from(out);
}

function resolveWikilink(target: string, alias: string | undefined, opts: CompileOptions): { label: string; href?: string } {
  const cleanTarget = target.trim();
  const [pagePart, headingPart] = cleanTarget.split('#');
  const label = (alias && alias.trim()) || headingPart?.trim() || pagePart.trim();

  if (opts.wikilinkMode === 'slug-link' && opts.siteBaseUrl) {
    const base = opts.siteBaseUrl.replace(/\/+$/, '');
    const pageSlug = pagePart.trim() ? `/${slugify(pagePart.trim())}` : '';
    const hash = headingPart?.trim() ? `#${slugify(headingPart.trim())}` : '';
    return { label, href: `${base}${pageSlug}${hash}` };
  }
  return { label };
}

function extractAssetsAndNormalizeBody(
  body: string,
  opts: CompileOptions
): { normalized: string; assets: ExtractedAsset[] } {
  const assets: ExtractedAsset[] = [];
  const byPath = new Map<string, ExtractedAsset>();

  const registerAsset = (raw: string, rawPath: string, alt: string, width?: number): ExtractedAsset => {
    const cleanPath = rawPath.trim().replace(/^\.\//, '');
    const existing = byPath.get(cleanPath);
    if (existing) return existing;
    const asset: ExtractedAsset = {
      raw,
      path: cleanPath,
      filename: getBasename(cleanPath),
      alt: alt || getBasename(cleanPath).replace(IMAGE_EXTENSIONS, ''),
      width,
      placeholder: `__VP_ASSET_${assets.length}__`,
    };
    assets.push(asset);
    byPath.set(cleanPath, asset);
    return asset;
  };

  // Preserve fenced code blocks while transforming embeds.
  const segments = body.split(/(```[\s\S]*?```)/g);
  const normalized = segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;

      // 1. Obsidian image embeds: ![[path/to/image.png|400]] or ![[image.png|Alt text]]
      let out = seg.replace(/!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (full, target: string, mod?: string) => {
        const cleanTarget = target.trim();
        if (!IMAGE_EXTENSIONS.test(cleanTarget)) {
          // Non-image note transclusion fallback: show plain title link text
          return resolveWikilink(cleanTarget, mod, opts).label;
        }
        const width = mod && /^\d+$/.test(mod.trim()) ? Number(mod.trim()) : undefined;
        const alt = width ? '' : mod?.trim() ?? '';
        const asset = registerAsset(full, cleanTarget, alt, width);
        return `![${asset.alt}](${asset.placeholder})`;
      });

      // 2. Standard local Markdown images: ![alt](./path.png)
      out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (full, alt: string, src: string) => {
        if (/^(https?:|data:|__VP_ASSET_)/i.test(src)) return full;
        const asset = registerAsset(full, decodeURIComponent(src), alt);
        return `![${asset.alt}](${asset.placeholder})`;
      });

      return out;
    })
    .join('');

  return { normalized, assets };
}

function getResolvedAssetUrl(asset: ExtractedAsset, opts: CompileOptions): string {
  const mapped = opts.assetUrlMap?.[asset.path] ?? opts.assetUrlMap?.[asset.filename];
  if (mapped) return mapped;
  if (opts.markdownAssetBasePath) {
    const prefix = opts.markdownAssetBasePath.replace(/\/+$/, '');
    return `${prefix}/${encodeURIComponent(asset.filename)}`;
  }
  return asset.path;
}

function replaceAssetPlaceholders(text: string, assets: ExtractedAsset[], opts: CompileOptions): string {
  let out = text;
  for (const asset of assets) {
    const resolved = getResolvedAssetUrl(asset, opts);
    out = out.split(asset.placeholder).join(resolved);
  }
  return out;
}

function renderInlineMarkdown(raw: string, opts: CompileOptions, assets: ExtractedAsset[]): string {
  const codeSpans: string[] = [];
  let text = raw.replace(/`([^`]+)`/g, (_m, code: string) => {
    const idx = codeSpans.length;
    codeSpans.push(
      `<code style="background:#f1f5f9;padding:1px 5px;border-radius:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.9em;">${escapeHtml(code)}</code>`
    );
    return `__VP_CODE_${idx}__`;
  });

  // Escape raw HTML before inserting our generated tags.
  text = escapeHtml(text);

  // Images
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, src: string) => {
    const asset = assets.find((a) => a.placeholder === src);
    const resolved = asset ? getResolvedAssetUrl(asset, opts) : src;
    const widthStyle = asset?.width ? `width:${asset.width}px;max-width:100%;` : 'max-width:100%;height:auto;';
    return `<img src="${escapeHtml(resolved)}" alt="${alt}" style="${widthStyle}border-radius:6px;display:block;margin:12px 0;" />`;
  });

  // Obsidian wikilinks: [[Target|Alias]] or [[Target]]
  text = text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => {
    const resolved = resolveWikilink(target, alias, opts);
    if (resolved.href) {
      return `<a href="${escapeHtml(resolved.href)}" style="color:#2563eb;text-decoration:underline;">${resolved.label}</a>`;
    }
    return resolved.label;
  });

  // Standard markdown links
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
    if (!/^(https?:|mailto:|\/|#)/i.test(href)) return label;
    return `<a href="${href}" style="color:#2563eb;text-decoration:underline;">${label}</a>`;
  });

  // Obsidian highlights ==text==
  text = text.replace(/==([^=\n]+)==/g, '<mark style="background:#fef08a;padding:0 3px;border-radius:2px;">$1</mark>');
  // Bold + italic
  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  // Restore inline code spans
  text = text.replace(/__VP_CODE_(\d+)__/g, (_m, i: string) => codeSpans[Number(i)] ?? '');
  return text;
}

function renderCleanMarkdown(
  normalized: string,
  assets: ExtractedAsset[],
  opts: CompileOptions
): string {
  const segments = normalized.split(/(```[\s\S]*?```)/g);
  const transformed = segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      return seg.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => {
        const resolved = resolveWikilink(target, alias, opts);
        return resolved.href ? `[${resolved.label}](${resolved.href})` : resolved.label;
      });
    })
    .join('');

  return replaceAssetPlaceholders(transformed, assets, opts).trim();
}

function renderHtmlBlocks(
  markdown: string,
  opts: CompileOptions,
  assets: ExtractedAsset[]
): string {
  const lines = markdown.split('\n');
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block (including Mermaid)
    const fenceMatch = line.match(/^```([A-Za-z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1].toLowerCase();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const codeText = codeLines.join('\n');

      if (lang === 'mermaid') {
        if ((opts.mermaidMode ?? 'mermaid-ink') === 'mermaid-ink') {
          const encoded = utf8ToBase64Url(codeText);
          html.push(
            `<figure style="margin:16px 0;text-align:center;"><img src="https://mermaid.ink/svg/${encoded}" alt="Mermaid diagram" style="max-width:100%;height:auto;" /></figure>`
          );
        } else {
          html.push(`<pre class="mermaid"><code>${escapeHtml(codeText)}</code></pre>`);
        }
      } else {
        const langAttr = lang ? ` class="language-${escapeHtml(lang)}"` : '';
        html.push(
          `<pre style="background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:8px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.5;"><code${langAttr}>${escapeHtml(codeText)}</code></pre>`
        );
      }
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      html.push('<hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />');
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInlineMarkdown(headingMatch[2].trim(), opts, assets);
      const id = slugify(headingMatch[2].trim());
      html.push(`<h${level} id="${escapeHtml(id)}" style="line-height:1.25;margin:20px 0 10px;">${content}</h${level}>`);
      i++;
      continue;
    }

    // Obsidian Callout or standard blockquote
    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      const calloutHeader = quoteLines[0]?.match(/^\[!([A-Za-z]+)\][+-]?\s*(.*)$/);
      if (calloutHeader) {
        const typeKey = calloutHeader[1].toLowerCase();
        const style = CALLOUT_STYLES[typeKey] ?? CALLOUT_STYLES.note;
        const calloutTitle = calloutHeader[2]?.trim() || style.label;
        const innerBody = quoteLines.slice(1).join('\n').trim();
        const innerHtml = innerBody ? renderHtmlBlocks(innerBody, opts, assets) : '';
        html.push(
          `<aside data-callout="${escapeHtml(typeKey)}" style="border-left:4px solid ${style.border};background:${style.bg};padding:12px 16px;border-radius:6px;margin:16px 0;"><div style="font-weight:700;color:${style.title};margin-bottom:${innerHtml ? '6px' : '0'};">${escapeHtml(calloutTitle)}</div>${innerHtml}</aside>`
        );
      } else {
        const innerHtml = renderHtmlBlocks(quoteLines.join('\n'), opts, assets);
        html.push(
          `<blockquote style="border-left:3px solid #cbd5e1;padding:4px 16px;margin:16px 0;color:#475569;">${innerHtml}</blockquote>`
        );
      }
      continue;
    }

    // GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]+\|?\s*$/.test(lines[i + 1])
    ) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = splitRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        bodyRows.push(splitRow(lines[i]));
        i++;
      }

      const thead = headers
        .map(
          (h) =>
            `<th style="text-align:left;padding:8px 10px;border-bottom:2px solid #cbd5e1;background:#f8fafc;">${renderInlineMarkdown(h, opts, assets)}</th>`
        )
        .join('');
      const tbody = bodyRows
        .map(
          (row) =>
            `<tr>${headers
              .map(
                (_h, cIdx) =>
                  `<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${renderInlineMarkdown(row[cIdx] ?? '', opts, assets)}</td>`
              )
              .join('')}</tr>`
        )
        .join('');
      html.push(
        `<table style="border-collapse:collapse;width:100%;margin:16px 0;font-size:14px;"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>`
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const rawItem = lines[i].replace(/^\s*[-*+]\s+/, '');
        const taskMatch = rawItem.match(/^\[( |x|X)\]\s+(.*)$/);
        if (taskMatch) {
          const checked = taskMatch[1].toLowerCase() === 'x';
          items.push(
            `<li style="margin:4px 0;">${checked ? '☑' : '☐'} ${renderInlineMarkdown(taskMatch[2], opts, assets)}</li>`
          );
        } else {
          items.push(`<li style="margin:4px 0;">${renderInlineMarkdown(rawItem, opts, assets)}</li>`);
        }
        i++;
      }
      html.push(`<ul style="padding-left:22px;margin:12px 0;">${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(
          `<li style="margin:4px 0;">${renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ''), opts, assets)}</li>`
        );
        i++;
      }
      html.push(`<ol style="padding-left:22px;margin:12px 0;">${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (consume consecutive non-block lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,6}\s+|```|>|[-*+]\s+|\d+\.\s+|(-{3,}|\*{3,}|_{3,})\s*$)/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    const paraText = paraLines.join(' ').trim();
    if (paraText) {
      html.push(`<p style="margin:0 0 14px;line-height:1.65;">${renderInlineMarkdown(paraText, opts, assets)}</p>`);
    }
  }

  return html.join('\n');
}

function buildExcerpt(cleanMarkdown: string, fmDescription: unknown): string {
  if (typeof fmDescription === 'string' && fmDescription.trim()) {
    return fmDescription.trim().slice(0, 220);
  }
  const plain = cleanMarkdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > 180 ? `${plain.slice(0, 177)}...` : plain;
}

export function compileObsidianNote(markdown: string, opts: CompileOptions = {}): CompiledNote {
  const parsed = parseNote(markdown);
  const withoutComments = stripObsidianComments(parsed.body);
  const { normalized, assets } = extractAssetsAndNormalizeBody(withoutComments, opts);

  const fmTitle = typeof parsed.frontmatter.title === 'string' ? parsed.frontmatter.title.trim() : '';
  const firstHeading = normalized.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? '';
  const title = fmTitle || opts.fallbackTitle || firstHeading || 'Untitled Post';

  const fmSlug = typeof parsed.frontmatter.slug === 'string' ? parsed.frontmatter.slug.trim() : '';
  const slug = fmSlug ? slugify(fmSlug) : slugify(title);

  const tags = extractTagsFromNote(withoutComments, parsed.frontmatter.tags);
  const cleanMarkdown = renderCleanMarkdown(normalized, assets, opts);
  const html = renderHtmlBlocks(normalized, opts, assets);
  const excerpt = buildExcerpt(cleanMarkdown, parsed.frontmatter.description ?? parsed.frontmatter.excerpt);

  return {
    title,
    slug,
    excerpt,
    tags,
    frontmatter: parsed.frontmatter,
    bodyMarkdown: parsed.body,
    cleanMarkdown,
    html,
    assets,
  };
}

export function compileCleanMarkdown(markdown: string, opts: CompileOptions = {}): string {
  return compileObsidianNote(markdown, opts).cleanMarkdown;
}
