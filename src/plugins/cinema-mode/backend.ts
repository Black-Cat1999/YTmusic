import { net, shell } from 'electron';

import { createBackend } from '@/utils';

const GITHUB_PROFILE_URL = 'https://github.com/Black-Cat1999';
const GITHUB_REPO_URL = 'https://github.com/Black-Cat1999/YTmusic';

const handlers = {
  async fetchImageDataUrl(url: string): Promise<string | null> {
    try {
      const res = await net.fetch(url);
      if (!res.ok) {
        return null;
      }
      const contentType = res.headers.get('content-type') || 'image/jpeg';
      const bytes = Buffer.from(await res.arrayBuffer());
      return `data:${contentType};base64,${bytes.toString('base64')}`;
    } catch {
      return null;
    }
  },
  async openGitHubLink(target: 'profile' | 'repo' = 'profile'): Promise<void> {
    const url = target === 'repo' ? GITHUB_REPO_URL : GITHUB_PROFILE_URL;
    await shell.openExternal(url);
  },
};

export const backend = createBackend({
  start(ctx) {
    ctx.ipc.removeHandler('cinema-mode:fetch-image');
    ctx.ipc.removeHandler('cinema-mode:open-github');
    ctx.ipc.handle('cinema-mode:fetch-image', (url: string) =>
      handlers.fetchImageDataUrl(url),
    );
    ctx.ipc.handle('cinema-mode:open-github', (target?: 'profile' | 'repo') =>
      handlers.openGitHubLink(target),
    );
  },
  stop(ctx) {
    ctx.ipc.removeHandler('cinema-mode:fetch-image');
    ctx.ipc.removeHandler('cinema-mode:open-github');
  },
});
