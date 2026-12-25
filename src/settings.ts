import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import { activateLicense, deactivateLicense, isProActive } from './core/license';
import type VaultPressPlugin from './main';

export class VaultPressSettingTab extends PluginSettingTab {
  plugin: VaultPressPlugin;

  constructor(app: App, plugin: VaultPressPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('h2', { text: 'VaultPress Publisher Settings' });

    // --- Compiler Settings (Free) ---
    containerEl.createEl('h3', { text: 'Compiler (Free Forever)' });

    new Setting(containerEl)
      .setName('Wikilink mode')
      .setDesc('Convert [[Page|Alias]] to plain text or blog links using your site base URL.')
      .addDropdown((dd) =>
        dd
          .addOption('plain', 'Plain text (recommended for Substack / Beehiiv)')
          .addOption('slug-link', 'Slug links (requires Site Base URL)')
          .setValue(this.plugin.settings.wikilinkMode)
          .onChange(async (val) => {
            this.plugin.settings.wikilinkMode = val === 'slug-link' ? 'slug-link' : 'plain';
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Site base URL')
      .setDesc('Used when Wikilink mode is "Slug links" (e.g. https://blog.example.com).')
      .addText((text) =>
        text
          .setPlaceholder('https://blog.example.com')
          .setValue(this.plugin.settings.siteBaseUrl)
          .onChange(async (val) => {
            this.plugin.settings.siteBaseUrl = val.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Mermaid rendering')
      .setDesc('Render ```mermaid blocks as portable SVG images (via mermaid.ink) or raw code blocks.')
      .addDropdown((dd) =>
        dd
          .addOption('mermaid-ink', 'Portable SVG image (mermaid.ink)')
          .addOption('code-block', 'Keep <pre class="mermaid"> block')
          .setValue(this.plugin.settings.mermaidMode)
          .onChange(async (val) => {
            this.plugin.settings.mermaidMode = val === 'code-block' ? 'code-block' : 'mermaid-ink';
            await this.plugin.saveSettings();
          })
      );

    // --- Pro License ---
    containerEl.createEl('h3', { text: 'VaultPress Pro License (Optional Payments)' });
    const proActive = isProActive(this.plugin.settings.license);
    const badgeLine = containerEl.createEl('p');
    const badge = badgeLine.createEl('span', {
      cls: `vaultpress-status-badge${proActive ? ' is-pro' : ''}`,
      text: proActive
        ? `PRO ${this.plugin.settings.license.planTier.toUpperCase()} ACTIVE`
        : 'FREE TIER',
    });
    badge.setAttribute('aria-label', proActive ? 'Pro active' : 'Free tier');

    let keyInput = this.plugin.settings.license.licenseKey;
    new Setting(containerEl)
      .setName('License key')
      .setDesc('Activates Ghost, WordPress, and GitHub SSG PR publishing (14-day offline grace).')
      .addText((text) =>
        text
          .setPlaceholder('VP-XXXX-XXXX-XXXX-XXXX')
          .setValue(keyInput)
          .onChange((val) => {
            keyInput = val.trim();
          })
      )
      .addButton((btn) =>
        btn
          .setButtonText(proActive ? 'Re-verify' : 'Activate')
          .setCta()
          .onClick(async () => {
            btn.setDisabled(true);
            try {
              const result = await activateLicense(
                keyInput,
                this.plugin.settings.license,
                'Obsidian VaultPress'
              );
              if (!result.ok) {
                new Notice(`VaultPress: ${result.error}`);
              } else {
                this.plugin.settings.license = result.state;
                await this.plugin.saveSettings();
                new Notice(`VaultPress Pro (${result.state.planTier}) activated!`);
                this.display();
              }
            } catch {
              new Notice('VaultPress: Network error contacting license server.');
            } finally {
              btn.setDisabled(false);
            }
          })
      );

    if (proActive) {
      new Setting(containerEl)
        .setName('Deactivate this device')
        .setDesc('Frees an activation slot on your license.')
        .addButton((btn) =>
          btn.setButtonText('Deactivate').onClick(async () => {
            this.plugin.settings.license = await deactivateLicense(this.plugin.settings.license);
            await this.plugin.saveSettings();
            new Notice('VaultPress: Device deactivated.');
            this.display();
          })
        );
    }

    // --- Ghost ---
    containerEl.createEl('h3', { text: 'Ghost Admin API (Pro)' });
    new Setting(containerEl)
      .setName('Ghost site URL')
      .addText((t) =>
        t
          .setPlaceholder('https://your-site.ghost.io')
          .setValue(this.plugin.settings.ghostUrl)
          .onChange(async (v) => {
            this.plugin.settings.ghostUrl = v.trim();
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName('Ghost Admin API key')
      .setDesc('Format: {id}:{hexSecret}. Stored locally in Obsidian.')
      .addText((t) => {
        t.inputEl.type = 'password';
        t.setPlaceholder('id:secret')
          .setValue(this.plugin.settings.ghostAdminApiKey)
          .onChange(async (v) => {
            this.plugin.settings.ghostAdminApiKey = v.trim();
            await this.plugin.saveSettings();
          });
      });
    new Setting(containerEl)
      .setName('Default Ghost status')
      .addDropdown((dd) =>
        dd
          .addOption('draft', 'Draft')
          .addOption('published', 'Published')
          .setValue(this.plugin.settings.ghostDefaultStatus)
          .onChange(async (v) => {
            this.plugin.settings.ghostDefaultStatus = v === 'published' ? 'published' : 'draft';
            await this.plugin.saveSettings();
          })
      );

    // --- WordPress ---
    containerEl.createEl('h3', { text: 'WordPress REST API (Pro)' });
    new Setting(containerEl)
      .setName('WordPress site URL')
      .addText((t) =>
        t
          .setPlaceholder('https://yourblog.com')
          .setValue(this.plugin.settings.wpUrl)
          .onChange(async (v) => {
            this.plugin.settings.wpUrl = v.trim();
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName('WordPress username')
      .addText((t) =>
        t
          .setValue(this.plugin.settings.wpUsername)
          .onChange(async (v) => {
            this.plugin.settings.wpUsername = v.trim();
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName('WordPress Application Password')
      .addText((t) => {
        t.inputEl.type = 'password';
        t.setPlaceholder('xxxx xxxx xxxx xxxx')
          .setValue(this.plugin.settings.wpAppPassword)
          .onChange(async (v) => {
            this.plugin.settings.wpAppPassword = v.trim();
            await this.plugin.saveSettings();
          });
      });

    // --- GitHub SSG ---
    containerEl.createEl('h3', { text: 'GitHub SSG PR (Astro / Hugo / Quartz — Pro)' });
    new Setting(containerEl)
      .setName('Repository owner')
      .addText((t) =>
        t
          .setPlaceholder('username-or-org')
          .setValue(this.plugin.settings.githubOwner)
          .onChange(async (v) => {
            this.plugin.settings.githubOwner = v.trim();
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName('Repository name')
      .addText((t) =>
        t
          .setPlaceholder('my-astro-blog')
          .setValue(this.plugin.settings.githubRepo)
          .onChange(async (v) => {
            this.plugin.settings.githubRepo = v.trim();
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName('Content directory')
      .addText((t) =>
        t
          .setPlaceholder('src/content/blog')
          .setValue(this.plugin.settings.githubContentDir)
          .onChange(async (v) => {
            this.plugin.settings.githubContentDir = v.trim();
            await this.plugin.saveSettings();
          })
      );
    new Setting(containerEl)
      .setName('GitHub Fine-Grained PAT')
      .setDesc('Requires Contents: Read & Write and Pull Requests: Read & Write.')
      .addText((t) => {
        t.inputEl.type = 'password';
        t.setPlaceholder('github_pat_...')
          .setValue(this.plugin.settings.githubToken)
          .onChange(async (v) => {
            this.plugin.settings.githubToken = v.trim();
            await this.plugin.saveSettings();
          });
      });
  }
}
