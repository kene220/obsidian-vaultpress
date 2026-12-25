import { Notice, Plugin, TFile, requestUrl } from 'obsidian';
import { compileObsidianNote } from './core/compiler';
import { upsertFrontmatterFields } from './core/frontmatter';
import { createObsidianTransport, inferMimeType } from './core/http';
import {
  createEmptyLicenseState,
  isProActive,
  verifyLicenseWithOfflineGrace,
} from './core/license';
import { publishToGhost } from './core/publishers/ghost';
import { publishToGitHubSsg } from './core/publishers/github-ssg';
import { publishToWordPress } from './core/publishers/wordpress';
import type { AssetBinary, CompileOptions, VaultPressSettings } from './core/types';
import { PreviewModal } from './preview-modal';
import { VaultPressSettingTab } from './settings';

const DEFAULT_SETTINGS: VaultPressSettings = {
  wikilinkMode: 'plain',
  siteBaseUrl: '',
  mermaidMode: 'mermaid-ink',
  ghostUrl: '',
  ghostAdminApiKey: '',
  ghostDefaultStatus: 'draft',
  wpUrl: '',
  wpUsername: '',
  wpAppPassword: '',
  wpDefaultStatus: 'draft',
  githubOwner: '',
  githubRepo: '',
  githubBaseBranch: 'main',
  githubContentDir: 'src/content/blog',
  githubAssetsDir: 'public/images/posts',
  githubPublicAssetsPrefix: '/images/posts',
  githubToken: '',
  license: createEmptyLicenseState(),
};

export default class VaultPressPlugin extends Plugin {
  settings: VaultPressSettings = { ...DEFAULT_SETTINGS };

  async onload(): Promise<void> {
    await this.loadSettings();

    this.addRibbonIcon('send', 'VaultPress: Preview & Copy Clean HTML', () => {
      void this.openPreviewForActiveNote();
    });

    this.addCommand({
      id: 'vaultpress-copy-clean-html',
      name: 'Copy clean HTML for Substack / Beehiiv (Free)',
      callback: () => void this.copyCleanHtmlForActiveNote(),
    });

    this.addCommand({
      id: 'vaultpress-copy-clean-markdown',
      name: 'Copy clean Markdown (Free)',
      callback: () => void this.copyCleanMarkdownForActiveNote(),
    });

    this.addCommand({
      id: 'vaultpress-preview-note',
      name: 'Preview compiled output (Free)',
      callback: () => void this.openPreviewForActiveNote(),
    });

    this.addCommand({
      id: 'vaultpress-publish-ghost',
      name: 'Publish / update current note to Ghost (Pro)',
      callback: () => void this.publishActiveNoteToGhost(),
    });

    this.addCommand({
      id: 'vaultpress-publish-wordpress',
      name: 'Publish / update current note to WordPress (Pro)',
      callback: () => void this.publishActiveNoteToWordPress(),
    });

    this.addCommand({
      id: 'vaultpress-open-github-pr',
      name: 'Open Astro / Hugo GitHub PR (Pro)',
      callback: () => void this.publishActiveNoteToGitHub(),
    });

    this.addSettingTab(new VaultPressSettingTab(this.app, this));

    // Silent background license verification honoring 14-day offline grace
    if (this.settings.license.active && this.settings.license.licenseKey) {
      void verifyLicenseWithOfflineGrace(this.settings.license).then(async (res) => {
        this.settings.license = res.state;
        await this.saveSettings();
      });
    }
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as Partial<VaultPressSettings> | null;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(loaded ?? {}),
      license: {
        ...createEmptyLicenseState(),
        ...(loaded?.license ?? {}),
      },
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private getCompileOptions(fallbackTitle: string): CompileOptions {
    return {
      fallbackTitle,
      wikilinkMode: this.settings.wikilinkMode,
      siteBaseUrl: this.settings.siteBaseUrl,
      mermaidMode: this.settings.mermaidMode,
    };
  }

  private getActiveNoteFile(): TFile | null {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') {
      new Notice('VaultPress: Open a Markdown note first.');
      return null;
    }
    return file;
  }

  private requirePro(): boolean {
    if (isProActive(this.settings.license)) return true;
    new Notice(
      'VaultPress Pro required for direct CMS/GitHub publishing. Activate a key in Settings → VaultPress (free export stays unlimited).'
    );
    return false;
  }

  private async resolveLocalAssets(file: TFile, markdown: string): Promise<AssetBinary[]> {
    const compiled = compileObsidianNote(markdown, this.getCompileOptions(file.basename));
    const out: AssetBinary[] = [];
    for (const asset of compiled.assets) {
      const target = this.app.metadataCache.getFirstLinkpathDest(asset.path, file.path);
      if (!target) continue;
      const buf = await this.app.vault.readBinary(target);
      out.push({
        path: asset.path,
        filename: target.name,
        mimeType: inferMimeType(target.name),
        data: new Uint8Array(buf),
      });
    }
    return out;
  }

  private async copyCleanHtmlForActiveNote(): Promise<void> {
    const file = this.getActiveNoteFile();
    if (!file) return;
    const raw = await this.app.vault.read(file);
    const compiled = compileObsidianNote(raw, this.getCompileOptions(file.basename));
    await navigator.clipboard.writeText(compiled.html);
    new Notice(`VaultPress: Copied clean HTML (${compiled.assets.length} local image refs).`);
  }

  private async copyCleanMarkdownForActiveNote(): Promise<void> {
    const file = this.getActiveNoteFile();
    if (!file) return;
    const raw = await this.app.vault.read(file);
    const compiled = compileObsidianNote(raw, this.getCompileOptions(file.basename));
    await navigator.clipboard.writeText(compiled.cleanMarkdown);
    new Notice('VaultPress: Copied clean Markdown.');
  }

  private async openPreviewForActiveNote(): Promise<void> {
    const file = this.getActiveNoteFile();
    if (!file) return;
    const raw = await this.app.vault.read(file);
    const compiled = compileObsidianNote(raw, this.getCompileOptions(file.basename));
    new PreviewModal(this.app, compiled).open();
  }

  private async publishActiveNoteToGhost(): Promise<void> {
    if (!this.requirePro()) return;
    const file = this.getActiveNoteFile();
    if (!file) return;
    try {
      const raw = await this.app.vault.read(file);
      const assets = await this.resolveLocalAssets(file, raw);
      const result = await publishToGhost({
        ghostUrl: this.settings.ghostUrl,
        adminApiKey: this.settings.ghostAdminApiKey,
        markdown: raw,
        assets,
        defaultStatus: this.settings.ghostDefaultStatus,
        compileOptions: this.getCompileOptions(file.basename),
        transport: createObsidianTransport(requestUrl),
      });
      const updated = upsertFrontmatterFields(raw, {
        vaultpress_ghost_id: result.remoteId,
        vaultpress_url: result.url,
        vaultpress_published_at: result.publishedAt,
      });
      await this.app.vault.modify(file, updated);
      new Notice(`VaultPress: Ghost post ${result.mode}! (${result.url})`);
    } catch (err) {
      new Notice(`VaultPress Ghost Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async publishActiveNoteToWordPress(): Promise<void> {
    if (!this.requirePro()) return;
    const file = this.getActiveNoteFile();
    if (!file) return;
    try {
      const raw = await this.app.vault.read(file);
      const assets = await this.resolveLocalAssets(file, raw);
      const result = await publishToWordPress({
        wpUrl: this.settings.wpUrl,
        username: this.settings.wpUsername,
        appPassword: this.settings.wpAppPassword,
        markdown: raw,
        assets,
        defaultStatus: this.settings.wpDefaultStatus,
        compileOptions: this.getCompileOptions(file.basename),
        transport: createObsidianTransport(requestUrl),
      });
      const updated = upsertFrontmatterFields(raw, {
        vaultpress_wp_id: result.remoteId,
        vaultpress_url: result.url,
        vaultpress_published_at: result.publishedAt,
      });
      await this.app.vault.modify(file, updated);
      new Notice(`VaultPress: WordPress post ${result.mode}! (${result.url})`);
    } catch (err) {
      new Notice(`VaultPress WP Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async publishActiveNoteToGitHub(): Promise<void> {
    if (!this.requirePro()) return;
    const file = this.getActiveNoteFile();
    if (!file) return;
    try {
      const raw = await this.app.vault.read(file);
      const assets = await this.resolveLocalAssets(file, raw);
      const result = await publishToGitHubSsg({
        owner: this.settings.githubOwner,
        repo: this.settings.githubRepo,
        baseBranch: this.settings.githubBaseBranch,
        contentDir: this.settings.githubContentDir,
        assetsDir: this.settings.githubAssetsDir,
        publicAssetsPrefix: this.settings.githubPublicAssetsPrefix,
        token: this.settings.githubToken,
        markdown: raw,
        assets,
        compileOptions: this.getCompileOptions(file.basename),
        transport: createObsidianTransport(requestUrl),
      });
      new Notice(`VaultPress: Opened PR #${result.remoteId}! (${result.url})`);
    } catch (err) {
      new Notice(`VaultPress GitHub Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
