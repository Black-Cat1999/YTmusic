import { toKeyEvent } from 'keyboardevent-from-electron-accelerator';
import keyEventAreEqual from 'keyboardevents-areequal';
import { createSignal, Show } from 'solid-js';
import { render } from 'solid-js/web';

import { t } from '@/i18n';
import {
  isMusicOrVideoTrack,
  isPlayerMenu,
} from '@/plugins/utils/renderer/check';
import { getSongMenu } from '@/providers/dom-elements';
import { createRenderer } from '@/utils';
import { waitForElement } from '@/utils/wait-for-element';

import { CinemaOverlay } from './CinemaOverlay';
import {
  clearLyricsStore,
  initLyricsStore,
  setActiveLyricsVideoId,
} from './lyrics-store';
import { OpenSourceCard, SidebarOpenSourceItem } from './OpenSourceCard';
import {
  attachPearPlayerBridge,
  type CinemaSongSnapshot,
  detachPearPlayerBridge,
  handleSongInfoFromIpc,
} from './player-bridge';
import { PlayerBarCinemaButton, SongMenuCinemaItem } from './PlayerBarButton';
import { disposeReactiveRoot } from './reactive-root';

import { DEFAULT_CINEMA_MODE_CONFIG, type CinemaModeConfig } from '../types';

import type { SongInfo } from '@/providers/song-info';
import type { RendererContext } from '@/types/contexts';
import type { MusicPlayer } from '@/types/music-player';

// Guard shared IPC channels so stop() never clears listeners owned by core or other plugins,
// and re-enabling the plugin never stacks duplicate listeners.
let songInfoIpcHooked = false;
let activeSongInfoHandler: ((info: SongInfo) => void) | null = null;
let toggleIpcHooked = false;
let activeToggleHandler: (() => void) | null = null;

function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('hidden')) return false;
  return getComputedStyle(el).display !== 'none';
}

function findActiveRightPanelContents(): HTMLElement | null {
  const responses = Array.from(
    document.querySelectorAll<HTMLElement>('ytmusic-browse-response'),
  );
  const visibleResponse =
    responses.find((el) => isElementVisible(el)) ?? responses.at(-1);
  if (!visibleResponse || visibleResponse.hasAttribute('hidden')) {
    return null;
  }
  return (
    visibleResponse.querySelector<HTMLElement>(
      'ytmusic-section-list-renderer > #contents',
    ) ??
    visibleResponse.querySelector<HTMLElement>(
      'ytmusic-single-column-browse-results-renderer #contents',
    ) ??
    visibleResponse.querySelector<HTMLElement>('#contents')
  );
}

function findPrimaryGuideItemsContainer(): {
  items: HTMLElement;
  afterLibraryEntry: Element | null;
} | null {
  const guides = Array.from(
    document.querySelectorAll<HTMLElement>('ytmusic-guide-renderer'),
  );
  const visibleGuide =
    guides.find((el) => isElementVisible(el)) ?? guides.at(0);
  if (!visibleGuide) return null;

  const firstSection = visibleGuide.querySelector<HTMLElement>(
    'ytmusic-guide-section-renderer',
  );
  const items = firstSection?.querySelector<HTMLElement>('#items');
  if (!items) return null;

  const entries = Array.from(
    items.querySelectorAll<HTMLElement>('ytmusic-guide-entry-renderer'),
  );
  if (entries.length === 0) return null;

  const libraryEntry =
    entries.find((entry) => {
      const text = entry.textContent?.trim().toLowerCase() ?? '';
      return text === 'library' || text.startsWith('library');
    }) ??
    entries[2] ??
    entries[entries.length - 1];

  return { items, afterLibraryEntry: libraryEntry ?? null };
}

export const renderer = createRenderer<
  {
    configSignal?: [
      () => CinemaModeConfig,
      (v: CinemaModeConfig) => CinemaModeConfig,
    ];
    isOpenSignal?: [() => boolean, (v: boolean) => boolean];
    ctx?: RendererContext<CinemaModeConfig>;
    disposeOverlay?: () => void;
    disposeBarBtn?: () => void;
    disposeMenuBtn?: () => void;
    disposeOssCard?: () => void;
    disposeOssPage?: () => void;
    disposeOssSidebar?: () => void;
    overlayRoot?: HTMLDivElement;
    barBtnHost?: HTMLDivElement;
    menuItemHost?: HTMLDivElement;
    ossCardHost?: HTMLDivElement;
    ossPageHost?: HTMLDivElement;
    ossSidebarHost?: HTMLDivElement;
    popupObserver?: MutationObserver;
    browseObserver?: MutationObserver;
    navigateListener?: () => void;
    docClickListener?: (event: MouseEvent) => void;
    keydownListener?: (event: KeyboardEvent) => void;
    lastResolvedKey?: string;
    isRunning?: boolean;
    toggleCinemaMode: () => void;
    onSongUpdated: (song: CinemaSongSnapshot) => void;
    mountOpenSourceUi: (ctx: RendererContext<CinemaModeConfig>) => void;
  },
  CinemaModeConfig
>({
  toggleCinemaMode() {
    if (!this.isOpenSignal) return;
    const [isOpen, setIsOpen] = this.isOpenSignal;
    setIsOpen(!isOpen());
  },

  onSongUpdated(song: CinemaSongSnapshot) {
    const key = `${song.videoId}::${song.title}::${song.artist}`;
    if (this.lastResolvedKey === key) {
      return;
    }
    this.lastResolvedKey = key;
    setActiveLyricsVideoId(song.videoId);
  },

  async start(ctx: RendererContext<CinemaModeConfig>) {
    this.isRunning = true;
    this.ctx = ctx;
    const loadedConfig = {
      ...DEFAULT_CINEMA_MODE_CONFIG,
      ...(await ctx.getConfig()),
    };

    if (!this.isRunning) return;

    const [config, setConfig] = createSignal<CinemaModeConfig>(loadedConfig);
    const [isOpen, setIsOpen] = createSignal<boolean>(false);
    this.configSignal = [config, setConfig];
    this.isOpenSignal = [isOpen, setIsOpen];

    initLyricsStore();

    // Mount overlay root into document.body
    const overlayRoot = document.createElement('div');
    overlayRoot.id = 'pear-cinema-mode-root';
    document.body.appendChild(overlayRoot);
    this.overlayRoot = overlayRoot;

    this.disposeOverlay = render(
      () => (
        <Show when={isOpen()}>
          <CinemaOverlay
            config={config()}
            ipc={ctx.ipc}
            onClose={() => setIsOpen(false)}
            onUpdateConfig={(partial) => {
              setConfig({ ...config(), ...partial });
              ctx.setConfig(partial);
            }}
          />
        </Show>
      ),
      overlayRoot,
    );

    activeToggleHandler = () => {
      this.toggleCinemaMode();
    };
    if (!toggleIpcHooked) {
      toggleIpcHooked = true;
      ctx.ipc.on('cinema-mode:toggle-overlay', () => {
        activeToggleHandler?.();
      });
    }

    activeSongInfoHandler = (info: SongInfo) => {
      handleSongInfoFromIpc(info, (song) => this.onSongUpdated(song));
    };
    if (!songInfoIpcHooked) {
      songInfoIpcHooked = true;
      ctx.ipc.on('peard:update-song-info', (info: SongInfo) => {
        activeSongInfoHandler?.(info);
      });
    }

    // Global shortcut listener (configurable via Plugins -> Cinema Mode -> Shortcut)
    this.keydownListener = (event: KeyboardEvent) => {
      const hotkey = config().hotkey;
      if (!hotkey) return;

      const activeTag = document.activeElement?.tagName;
      if (
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        (document.activeElement as HTMLElement | null)?.isContentEditable
      ) {
        return;
      }

      if (
        document.querySelector<HTMLElement & { opened: boolean }>(
          'ytmusic-search-box',
        )?.opened
      ) {
        return;
      }

      const targetEvent = toKeyEvent(hotkey);
      if (keyEventAreEqual(event, targetEvent)) {
        event.preventDefault();
        this.toggleCinemaMode();
      }
    };
    window.addEventListener('keydown', this.keydownListener);

    this.mountOpenSourceUi(ctx);
  },

  mountOpenSourceUi(ctx: RendererContext<CinemaModeConfig>) {
    if (this.ossSidebarHost || this.ossPageHost) return;

    const [showOssPage, setShowOssPage] = createSignal(false);
    const openGitHub = () => {
      ctx.ipc.invoke('cinema-mode:open-github', 'profile').catch(() => {});
    };
    const starGitHub = () => {
      ctx.ipc.invoke('cinema-mode:open-github', 'repo').catch(() => {});
    };

    const syncOssPageLayoutAttr = (open: boolean) => {
      const appLayout =
        document.querySelector<HTMLElement>('ytmusic-app-layout');
      if (!appLayout) return;
      if (open) {
        appLayout.setAttribute('data-pear-oss-open', 'true');
        appLayout.scrollTop = 0;
      } else {
        appLayout.removeAttribute('data-pear-oss-open');
      }
    };

    // 1. Left sidebar menu entry right after "Library"
    const sidebarHost = document.createElement('div');
    sidebarHost.className = 'pcm-guide-entry';
    this.ossSidebarHost = sidebarHost;
    this.disposeOssSidebar = render(
      () => (
        <SidebarOpenSourceItem
          active={showOssPage()}
          onClick={() => {
            const next = !showOssPage();
            setShowOssPage(next);
            syncOssPageLayoutAttr(next);
            attachOssRightPanel();
          }}
        />
      ),
      sidebarHost,
    );

    // 2. Dedicated right-panel view shown when the sidebar entry is clicked
    const ossPageHost = document.createElement('div');
    ossPageHost.className = 'pcm-oss-page-host';
    this.ossPageHost = ossPageHost;
    this.disposeOssPage = render(
      () => (
        <Show when={showOssPage()}>
          <div class="pcm-oss-page">
            <div class="pcm-oss-page-header">
              <span class="pcm-oss-page-eyebrow">
                Pear Desktop Custom Build
              </span>
              <button
                class="pcm-oss-close-btn"
                on:click={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowOssPage(false);
                  syncOssPageLayoutAttr(false);
                }}
                type="button"
              >
                Back to Music
              </button>
            </div>
            <OpenSourceCard
              onOpenGitHub={openGitHub}
              onStarGitHub={starGitHub}
            />
          </div>
        </Show>
      ),
      ossPageHost,
    );

    // 3. Also append card cleanly inside the active Library right panel
    const ossCardHost = document.createElement('div');
    ossCardHost.className = 'pcm-oss-host';
    this.ossCardHost = ossCardHost;
    this.disposeOssCard = render(
      () => (
        <OpenSourceCard onOpenGitHub={openGitHub} onStarGitHub={starGitHub} />
      ),
      ossCardHost,
    );

    const attachOssRightPanel = () => {
      if (!this.isRunning) return;

      const guideTarget = findPrimaryGuideItemsContainer();
      if (guideTarget && this.ossSidebarHost) {
        const expectedPrev = guideTarget.afterLibraryEntry;
        if (
          this.ossSidebarHost.parentElement !== guideTarget.items ||
          (expectedPrev &&
            this.ossSidebarHost.previousElementSibling !== expectedPrev)
        ) {
          if (expectedPrev) {
            expectedPrev.insertAdjacentElement('afterend', this.ossSidebarHost);
          } else {
            guideTarget.items.appendChild(this.ossSidebarHost);
          }
        }
      }

      const appContent = document.querySelector<HTMLElement>(
        'ytmusic-app-layout > #content',
      );
      if (
        appContent &&
        this.ossPageHost &&
        appContent.firstElementChild !== this.ossPageHost
      ) {
        appContent.prepend(this.ossPageHost);
      }

      if (window.location.pathname.startsWith('/library')) {
        const target = findActiveRightPanelContents();
        if (
          target &&
          this.ossCardHost &&
          target.lastElementChild !== this.ossCardHost
        ) {
          target.appendChild(this.ossCardHost);
        }
      } else if (this.ossCardHost?.parentElement) {
        this.ossCardHost.remove();
      }
    };

    let attachQueued = false;
    const scheduleAttach = () => {
      if (attachQueued) return;
      attachQueued = true;
      requestAnimationFrame(() => {
        attachQueued = false;
        attachOssRightPanel();
      });
    };

    attachOssRightPanel();
    const observerTarget =
      document.querySelector<HTMLElement>('ytmusic-app') ?? document.body;
    this.browseObserver = new MutationObserver(() => scheduleAttach());
    this.browseObserver.observe(observerTarget, {
      childList: true,
      subtree: true,
    });

    this.navigateListener = () => {
      if (showOssPage()) {
        setShowOssPage(false);
        syncOssPageLayoutAttr(false);
      }
      scheduleAttach();
    };
    window.addEventListener('yt-navigate-finish', this.navigateListener);

    this.docClickListener = (event: MouseEvent) => {
      if (!showOssPage()) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.pcm-guide-entry')) return;
      if (
        target.closest(
          'ytmusic-guide-entry-renderer, ytmusic-pivot-bar-item-renderer, ytmusic-nav-bar a, ytmusic-search-box',
        )
      ) {
        setShowOssPage(false);
        syncOssPageLayoutAttr(false);
      }
    };
    document.addEventListener('click', this.docClickListener, true);
  },

  async onPlayerApiReady(playerApi: MusicPlayer) {
    if (!this.isRunning) return;
    attachPearPlayerBridge(playerApi, (song) => this.onSongUpdated(song));

    // Add Cinema Mode button directly to YouTube Music's player bar right controls
    const rightControls =
      document.querySelector<HTMLElement>('.right-controls-buttons') ??
      (await waitForElement<HTMLElement>('.right-controls-buttons'));
    if (!this.isRunning) return;
    if (rightControls && !this.barBtnHost) {
      const host = document.createElement('div');
      host.className = 'pear-cinema-bar-host';
      host.style.display = 'inline-flex';
      host.style.alignItems = 'center';
      rightControls.prepend(host);
      this.barBtnHost = host;

      const isOpen = this.isOpenSignal?.[0] ?? (() => false);
      this.disposeBarBtn = render(
        () => (
          <PlayerBarCinemaButton
            isOpen={isOpen()}
            label={t('plugins.cinema-mode.templates.button')}
            onClick={() => this.toggleCinemaMode()}
          />
        ),
        host,
      );
    }

    // Also add Cinema Mode entry to Pear's song context menu
    const popupContainer =
      document.querySelector('ytmusic-popup-container') ??
      (await waitForElement<HTMLElement>('ytmusic-popup-container'));
    if (!this.isRunning) return;
    if (popupContainer && !this.menuItemHost) {
      const itemHost = document.createElement('div');
      itemHost.classList.add(
        'style-scope',
        'menu-item',
        'ytmusic-menu-popup-renderer',
      );
      itemHost.setAttribute('aria-disabled', 'false');
      itemHost.setAttribute('aria-selected', 'false');
      itemHost.setAttribute('role', 'option');
      itemHost.setAttribute('tabindex', '-1');
      this.menuItemHost = itemHost;

      this.disposeMenuBtn = render(
        () => (
          <SongMenuCinemaItem
            label={t('plugins.cinema-mode.templates.button')}
            onClick={() => {
              document.querySelector<HTMLButtonElement>('#icon')?.click();
              this.toggleCinemaMode();
            }}
          />
        ),
        itemHost,
      );

      this.popupObserver = new MutationObserver(() => {
        const menu = getSongMenu();
        if (
          !menu ||
          menu.contains(itemHost) ||
          !isMusicOrVideoTrack() ||
          !isPlayerMenu(menu)
        ) {
          return;
        }
        menu.prepend(itemHost);
      });

      this.popupObserver.observe(popupContainer, {
        childList: true,
        subtree: true,
      });
    }
  },

  onConfigChange(newConfig: CinemaModeConfig) {
    const merged = { ...DEFAULT_CINEMA_MODE_CONFIG, ...newConfig };
    this.configSignal?.[1](merged);
  },

  stop() {
    this.isRunning = false;
    delete document.documentElement.dataset.pearCinemaOpen;
    document.dispatchEvent(
      new CustomEvent('pear-cinema:state', { detail: { open: false } }),
    );
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    this.isOpenSignal?.[1](false);
    activeToggleHandler = null;
    activeSongInfoHandler = null;

    if (this.keydownListener) {
      window.removeEventListener('keydown', this.keydownListener);
      this.keydownListener = undefined;
    }

    if (this.navigateListener) {
      window.removeEventListener('yt-navigate-finish', this.navigateListener);
      this.navigateListener = undefined;
    }

    if (this.docClickListener) {
      document.removeEventListener('click', this.docClickListener, true);
      this.docClickListener = undefined;
    }

    document
      .querySelector<HTMLElement>('ytmusic-app-layout')
      ?.removeAttribute('data-pear-oss-open');

    this.popupObserver?.disconnect();
    this.popupObserver = undefined;
    this.browseObserver?.disconnect();
    this.browseObserver = undefined;

    this.disposeOverlay?.();
    this.disposeOverlay = undefined;
    this.disposeBarBtn?.();
    this.disposeBarBtn = undefined;
    this.disposeMenuBtn?.();
    this.disposeMenuBtn = undefined;
    this.disposeOssCard?.();
    this.disposeOssCard = undefined;
    this.disposeOssPage?.();
    this.disposeOssPage = undefined;
    this.disposeOssSidebar?.();
    this.disposeOssSidebar = undefined;

    this.overlayRoot?.remove();
    this.overlayRoot = undefined;
    this.barBtnHost?.remove();
    this.barBtnHost = undefined;
    this.menuItemHost?.remove();
    this.menuItemHost = undefined;
    this.ossCardHost?.remove();
    this.ossCardHost = undefined;
    this.ossPageHost?.remove();
    this.ossPageHost = undefined;
    this.ossSidebarHost?.remove();
    this.ossSidebarHost = undefined;

    detachPearPlayerBridge();
    clearLyricsStore();
    disposeReactiveRoot();
    this.lastResolvedKey = undefined;
  },
});
