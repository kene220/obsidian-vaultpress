import { App, Modal, Notice } from 'obsidian';
import type { CompiledNote } from './core/types';

const ALLOWED_TAGS = new Set([
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'P', 'BR', 'HR', 'BLOCKQUOTE', 'ASIDE', 'DIV', 'SPAN',
  'STRONG', 'B', 'EM', 'I', 'DEL', 'MARK', 'CODE', 'PRE',
  'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
  'A', 'IMG', 'FIGURE', 'FIGCAPTION',
]);

const ALLOWED_ATTRS = new Set(['href', 'src', 'alt', 'style', 'class', 'id', 'data-callout']);

/**
 * Safely clones parsed HTML nodes into an Obsidian container without ever calling innerHTML.
 */
function appendSanitizedNodes(target: HTMLElement, html: string): void {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const cloneNodeSafe = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent ?? '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;

    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (!ALLOWED_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      el.childNodes.forEach((child) => {
        const cloned = cloneNodeSafe(child);
        if (cloned) frag.appendChild(cloned);
      });
      return frag;
    }

    const cleanEl = document.createElement(tag.toLowerCase());
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (!ALLOWED_ATTRS.has(name)) continue;
      if ((name === 'href' || name === 'src') && !/^(https?:|mailto:|\/|#)/i.test(attr.value)) {
        continue;
      }
      cleanEl.setAttribute(name, attr.value);
    }
    el.childNodes.forEach((child) => {
      const cloned = cloneNodeSafe(child);
      if (cloned) cleanEl.appendChild(cloned);
    });
    return cleanEl;
  };

  doc.body.childNodes.forEach((child) => {
    const cloned = cloneNodeSafe(child);
    if (cloned) target.appendChild(cloned);
  });
}

export class PreviewModal extends Modal {
  private readonly compiled: CompiledNote;

  constructor(app: App, compiled: CompiledNote) {
    super(app);
    this.compiled = compiled;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();

    contentEl.createEl('h2', { text: `VaultPress Preview — ${this.compiled.title}` });
    contentEl.createEl('div', {
      cls: 'vaultpress-assets-summary',
      text: `Slug: ${this.compiled.slug} · Tags: ${this.compiled.tags.join(', ') || 'none'} · Local images found: ${this.compiled.assets.length}`,
    });

    const frame = contentEl.createEl('div', { cls: 'vaultpress-preview-frame' });
    appendSanitizedNodes(frame, this.compiled.html);

    const actions = contentEl.createEl('div', { cls: 'vaultpress-preview-actions' });

    const copyHtmlBtn = actions.createEl('button', {
      text: 'Copy Clean HTML (Substack / Beehiiv)',
      cls: 'mod-cta',
    });
    copyHtmlBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(this.compiled.html);
      new Notice('VaultPress: Clean HTML copied to clipboard.');
    });

    const copyMdBtn = actions.createEl('button', { text: 'Copy Clean Markdown' });
    copyMdBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(this.compiled.cleanMarkdown);
      new Notice('VaultPress: Clean Markdown copied to clipboard.');
    });

    const closeBtn = actions.createEl('button', { text: 'Close' });
    closeBtn.addEventListener('click', () => this.close());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
