import { compileObsidianNote } from '../compiler';
import { bytesToBase64, utf8ToBase64 } from '../http';
import type { AssetBinary, CompileOptions, HttpTransport, PublishResult } from '../types';

export interface GitHubSsgOptions {
  owner: string;
  repo: string;
  baseBranch?: string;
  contentDir?: string;
  assetsDir?: string;
  publicAssetsPrefix?: string;
  token: string;
  markdown: string;
  assets: AssetBinary[];
  compileOptions?: CompileOptions;
  transport: HttpTransport;
}

export async function publishToGitHubSsg(opts: GitHubSsgOptions): Promise<PublishResult> {
  const owner = opts.owner.trim();
  const repo = opts.repo.trim();
  const baseBranch = (opts.baseBranch ?? 'main').trim() || 'main';
  const contentDir = (opts.contentDir ?? 'src/content/blog').trim().replace(/^\/+|\/+$/g, '');
  const assetsDir = (opts.assetsDir ?? 'public/images/posts').trim().replace(/^\/+|\/+$/g, '');
  const publicPrefix = (opts.publicAssetsPrefix ?? '/images/posts').trim().replace(/\/+$/, '');

  if (!owner || !repo || !opts.token.trim()) {
    throw new Error('GitHub owner, repo, and Fine-Grained PAT are required.');
  }

  const headers = {
    Authorization: `Bearer ${opts.token.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  const compiled = compileObsidianNote(opts.markdown, {
    ...opts.compileOptions,
    markdownAssetBasePath: publicPrefix,
  });

  // 1. Get base branch SHA
  const refRes = await opts.transport({
    url: `https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
    method: 'GET',
    headers,
  });
  if (refRes.status < 200 || refRes.status >= 300) {
    throw new Error(`Failed to fetch base branch "${baseBranch}" (${refRes.status}).`);
  }
  const baseSha = (refRes.json as { object?: { sha?: string } })?.object?.sha;
  if (!baseSha) throw new Error('Could not resolve base branch commit SHA.');

  // 2. Create feature branch
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const branchName = `vaultpress/${compiled.slug}-${stamp}`;
  const branchRes = await opts.transport({
    url: `https://api.github.com/repos/${owner}/${repo}/git/refs`,
    method: 'POST',
    headers,
    contentType: 'application/json',
    body: JSON.stringify({ ref: `refs/heads/${branchName}`, sha: baseSha }),
  });
  if (branchRes.status < 200 || branchRes.status >= 300) {
    throw new Error(`Failed to create branch (${branchRes.status}): ${branchRes.text.slice(0, 200)}`);
  }

  // Helper to upsert file on feature branch
  const putFile = async (repoPath: string, contentB64: string, message: string) => {
    const existingRes = await opts.transport({
      url: `https://api.github.com/repos/${owner}/${repo}/contents/${repoPath}?ref=${encodeURIComponent(branchName)}`,
      method: 'GET',
      headers,
    });
    const existingSha =
      existingRes.status === 200 ? (existingRes.json as { sha?: string })?.sha : undefined;
    const putRes = await opts.transport({
      url: `https://api.github.com/repos/${owner}/${repo}/contents/${repoPath}`,
      method: 'PUT',
      headers,
      contentType: 'application/json',
      body: JSON.stringify({
        message,
        content: contentB64,
        branch: branchName,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });
    if (putRes.status < 200 || putRes.status >= 300) {
      throw new Error(`Failed to commit "${repoPath}" (${putRes.status}): ${putRes.text.slice(0, 200)}`);
    }
  };

  // 3. Commit images
  for (const asset of opts.assets) {
    const imgPath = `${assetsDir}/${asset.filename}`;
    await putFile(imgPath, bytesToBase64(asset.data), `chore(assets): upload ${asset.filename}`);
  }

  // 4. Commit clean Markdown post with SSG frontmatter
  const pubDate = new Date().toISOString().slice(0, 10);
  const ssgFrontmatter = [
    '---',
    `title: ${JSON.stringify(compiled.title)}`,
    `description: ${JSON.stringify(compiled.excerpt)}`,
    `pubDate: ${pubDate}`,
    `tags: [${compiled.tags.map((t) => JSON.stringify(t)).join(', ')}]`,
    '---',
    '',
  ].join('\n');

  const mdPath = `${contentDir}/${compiled.slug}.md`;
  await putFile(
    mdPath,
    utf8ToBase64(ssgFrontmatter + compiled.cleanMarkdown + '\n'),
    `feat(post): publish ${compiled.title}`
  );

  // 5. Open Pull Request
  const prRes = await opts.transport({
    url: `https://api.github.com/repos/${owner}/${repo}/pulls`,
    method: 'POST',
    headers,
    contentType: 'application/json',
    body: JSON.stringify({
      title: `feat(post): ${compiled.title}`,
      head: branchName,
      base: baseBranch,
      body: [
        `Published from Obsidian via **VaultPress**.`,
        '',
        `- Markdown: \`${mdPath}\``,
        `- Assets uploaded: ${opts.assets.length}`,
        `- Tags: ${compiled.tags.length > 0 ? compiled.tags.join(', ') : 'none'}`,
      ].join('\n'),
    }),
  });
  if (prRes.status < 200 || prRes.status >= 300) {
    throw new Error(`Failed to open PR (${prRes.status}): ${prRes.text.slice(0, 200)}`);
  }
  const pr = prRes.json as { number?: number; html_url?: string };
  return {
    ok: true,
    provider: 'github',
    mode: 'created',
    remoteId: String(pr.number ?? branchName),
    url: String(pr.html_url ?? `https://github.com/${owner}/${repo}/pulls`),
    publishedAt: new Date().toISOString(),
  };
}
