import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const template = JSON.parse(readFileSync(new URL('./barventis-release.json', import.meta.url), 'utf8'));
const commitPattern = /^[0-9a-f]{40}$/i;

function localRevision(root) {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return commitPattern.test(commit) ? commit : null;
  } catch {
    return null;
  }
}

export default function releaseManifest() {
  let root;

  return {
    name: 'barventis-release-manifest',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    generateBundle() {
      const { VERCEL, VERCEL_ENV, VERCEL_TARGET_ENV, VERCEL_GIT_COMMIT_SHA } = process.env;
      const sourceRevision = VERCEL === '1' || VERCEL_ENV
        ? (commitPattern.test(VERCEL_GIT_COMMIT_SHA ?? '') ? VERCEL_GIT_COMMIT_SHA : null)
        : localRevision(root);

      this.emitFile({
        type: 'asset',
        fileName: 'barventis-release.json',
        source: JSON.stringify({
          source_revision: sourceRevision,
          ...template,
          purpose: VERCEL_TARGET_ENV || VERCEL_ENV || 'local',
        }, null, 2) + '\n',
      });
    },
  };
}
