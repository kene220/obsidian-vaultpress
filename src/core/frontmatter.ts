import type { FrontmatterData, FrontmatterValue } from './types';

export interface ParsedNote {
  hasFrontmatter: boolean;
  frontmatter: FrontmatterData;
  rawFrontmatterLines: string[];
  body: string;
  eol: '\n' | '\r\n';
}

function parseScalar(raw: string): FrontmatterValue {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === 'null' || trimmed === '~') return null;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return [];
    return inner
      .split(',')
      .map((part) => part.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
  }
  return trimmed;
}

function serializeScalar(value: FrontmatterValue): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => JSON.stringify(v)).join(', ')}]`;
  }
  if (/[:#\[\]{}&,*!|>'"%@`\n]/.test(value) || value.trim() !== value) {
    return JSON.stringify(value);
  }
  return value;
}

export function parseNote(markdown: string): ParsedNote {
  const eol: '\n' | '\r\n' = markdown.includes('\r\n') ? '\r\n' : '\n';
  const normalized = markdown.replace(/\r\n/g, '\n');

  if (!normalized.startsWith('---\n')) {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      rawFrontmatterLines: [],
      body: normalized,
      eol,
    };
  }

  const endIdx = normalized.indexOf('\n---', 4);
  if (endIdx === -1) {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      rawFrontmatterLines: [],
      body: normalized,
      eol,
    };
  }

  const afterFence = normalized.slice(endIdx + 4);
  if (afterFence !== '' && !afterFence.startsWith('\n')) {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      rawFrontmatterLines: [],
      body: normalized,
      eol,
    };
  }

  const fmBlock = normalized.slice(4, endIdx);
  const rawFrontmatterLines = fmBlock === '' ? [] : fmBlock.split('\n');
  const body = afterFence.startsWith('\n') ? afterFence.slice(1) : afterFence;

  const frontmatter: FrontmatterData = {};
  let currentListKey: string | null = null;

  for (const line of rawFrontmatterLines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const listItemMatch = line.match(/^\s+-\s+(.*)$/);
    if (listItemMatch && currentListKey) {
      const existing = frontmatter[currentListKey];
      const itemVal = listItemMatch[1].trim().replace(/^["']|["']$/g, '');
      if (Array.isArray(existing)) {
        existing.push(itemVal);
      } else {
        frontmatter[currentListKey] = [itemVal];
      }
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1];
      const rest = kvMatch[2];
      if (rest.trim() === '') {
        frontmatter[key] = [];
        currentListKey = key;
      } else {
        frontmatter[key] = parseScalar(rest);
        currentListKey = null;
      }
    } else {
      currentListKey = null;
    }
  }

  return {
    hasFrontmatter: true,
    frontmatter,
    rawFrontmatterLines,
    body,
    eol,
  };
}

/**
 * Updates or inserts scalar frontmatter fields while preserving all existing keys
 * and the exact markdown body. Safe for repeated idempotent publishes.
 */
export function upsertFrontmatterFields(
  markdown: string,
  updates: Record<string, FrontmatterValue>
): string {
  const parsed = parseNote(markdown);
  const lines = [...parsed.rawFrontmatterLines];
  const handled = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^([A-Za-z0-9_-]+):/);
    if (!match) continue;
    const key = match[1];
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      lines[i] = `${key}: ${serializeScalar(updates[key])}`;
      handled.add(key);
    }
  }

  for (const [key, value] of Object.entries(updates)) {
    if (!handled.has(key)) {
      lines.push(`${key}: ${serializeScalar(value)}`);
    }
  }

  const out = `---\n${lines.join('\n')}\n---\n${parsed.body}`;
  return parsed.eol === '\r\n' ? out.replace(/\n/g, '\r\n') : out;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'untitled';
}
