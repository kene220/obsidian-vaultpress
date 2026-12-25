export type FrontmatterValue = string | number | boolean | string[] | null;
export type FrontmatterData = Record<string, FrontmatterValue>;

export interface ExtractedAsset {
  /** Exact raw token inside markdown (e.g. "![[hero.png|400]]" or "![Alt](./img/hero.png)") */
  raw: string;
  /** Normalized vault-relative path/filename (e.g. "hero.png" or "img/hero.png") */
  path: string;
  /** Basename used for uploads */
  filename: string;
  /** Alt text if provided */
  alt: string;
  /** Optional width parsed from Obsidian embed syntax `![[img.png|400]]` */
  width?: number;
  /** Stable placeholder key used when replacing URLs post-upload */
  placeholder: string;
}

export type WikilinkMode = 'plain' | 'slug-link';
export type MermaidMode = 'mermaid-ink' | 'code-block';

export interface CompileOptions {
  /** Fallback title if frontmatter has no `title` */
  fallbackTitle?: string;
  /** How `[[Page|Alias]]` wikilinks should render */
  wikilinkMode?: WikilinkMode;
  /** Base URL used when wikilinkMode === 'slug-link', e.g. "https://blog.example.com" */
  siteBaseUrl?: string;
  /** How ```mermaid fenced blocks render in HTML output */
  mermaidMode?: MermaidMode;
  /** Optional map of asset vault path -> uploaded HTTPS URL (or relative SSG URL) */
  assetUrlMap?: Record<string, string>;
  /** Optional prefix for rewritten asset paths in clean Markdown (e.g. "/images/") */
  markdownAssetBasePath?: string;
}

export interface CompiledNote {
  title: string;
  slug: string;
  excerpt: string;
  tags: string[];
  frontmatter: FrontmatterData;
  bodyMarkdown: string;
  cleanMarkdown: string;
  html: string;
  assets: ExtractedAsset[];
}

export interface HttpRequest {
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: string | ArrayBuffer;
  contentType?: string;
}

export interface HttpResponse {
  status: number;
  text: string;
  json: unknown;
  headers: Record<string, string>;
}

export type HttpTransport = (req: HttpRequest) => Promise<HttpResponse>;

export interface AssetBinary {
  path: string;
  filename: string;
  mimeType: string;
  data: Uint8Array;
}

export interface PublishResult {
  ok: true;
  provider: 'ghost' | 'wordpress' | 'github';
  mode: 'created' | 'updated';
  remoteId: string;
  url: string;
  publishedAt: string;
}

export interface LicenseState {
  active: boolean;
  licenseKey: string;
  planTier: 'solo' | 'team' | 'free';
  deviceId: string;
  offlineGrant?: string;
  graceUntil?: number;
  devicesUsed?: number;
  maxDevices?: number;
  lastVerifiedAt?: number;
}

export interface VaultPressSettings {
  wikilinkMode: WikilinkMode;
  siteBaseUrl: string;
  mermaidMode: MermaidMode;
  ghostUrl: string;
  ghostAdminApiKey: string;
  ghostDefaultStatus: 'draft' | 'published';
  wpUrl: string;
  wpUsername: string;
  wpAppPassword: string;
  wpDefaultStatus: 'draft' | 'publish';
  githubOwner: string;
  githubRepo: string;
  githubBaseBranch: string;
  githubContentDir: string;
  githubAssetsDir: string;
  githubPublicAssetsPrefix: string;
  githubToken: string;
  license: LicenseState;
}
