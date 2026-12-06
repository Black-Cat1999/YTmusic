import prompt from 'custom-electron-prompt';

import { t } from '@/i18n';
import promptOptions from '@/providers/prompt-options';

import type { CinemaModeConfig } from './types';
import type { MenuTemplate } from '@/menu';
import type { MenuContext } from '@/types/contexts';

const AURORA_HEIGHT_OPTIONS = [0.25, 0.35, 0.45, 0.6, 0.75, 0.9] as const;

export const onMenu = async ({
  window,
  getConfig,
  setConfig,
}: MenuContext<CinemaModeConfig>): Promise<MenuTemplate> => {
  const config = await getConfig();
  const activeHeight = config.auroraHeight ?? 0.45;

  return [
    {
      label: t('plugins.cinema-mode.menu.toggle'),
      click() {
        window.webContents.send('cinema-mode:toggle-overlay');
      },
    },
    { type: 'separator' },
    {
      label: t('plugins.cinema-mode.menu.visual-style.label'),
      submenu: [
        {
          label: t('plugins.cinema-mode.menu.visual-style.submenu.aurora'),
          type: 'radio',
          checked: (config.visualStyle ?? 'aurora') === 'aurora',
          click() {
            setConfig({ visualStyle: 'aurora' });
          },
        },
        {
          label: t('plugins.cinema-mode.menu.visual-style.submenu.classic'),
          type: 'radio',
          checked: config.visualStyle === 'classic',
          click() {
            setConfig({ visualStyle: 'classic' });
          },
        },
      ],
    },
    {
      label: t('plugins.cinema-mode.menu.lyrics-motion.label'),
      submenu: [
        {
          label: t('plugins.cinema-mode.menu.lyrics-motion.submenu.dynamic'),
          type: 'radio',
          checked: (config.lyricsMotion ?? 'dynamic') === 'dynamic',
          click() {
            setConfig({ lyricsMotion: 'dynamic' });
          },
        },
        {
          label: t('plugins.cinema-mode.menu.lyrics-motion.submenu.static'),
          type: 'radio',
          checked: config.lyricsMotion === 'static',
          click() {
            setConfig({ lyricsMotion: 'static' });
          },
        },
      ],
    },
    {
      label: t('plugins.cinema-mode.menu.aurora-height.label'),
      submenu: AURORA_HEIGHT_OPTIONS.map((height) => ({
        label: t('plugins.cinema-mode.menu.aurora-height.submenu.percent', {
          percent: Math.round(height * 100),
        }),
        type: 'radio' as const,
        checked: Math.abs(activeHeight - height) < 0.03,
        click() {
          setConfig({ auroraHeight: height });
        },
      })),
    },
    {
      label: t('plugins.cinema-mode.menu.use-fullscreen'),
      type: 'checkbox',
      checked: config.useFullscreen,
      click(item) {
        setConfig({ useFullscreen: item.checked });
      },
    },
    {
      label: t('plugins.cinema-mode.menu.hotkey.label'),
      type: 'checkbox',
      checked: Boolean(config.hotkey),
      async click(item) {
        const output = await prompt(
          {
            title: t('plugins.cinema-mode.menu.hotkey.prompt.title'),
            label: t('plugins.cinema-mode.menu.hotkey.prompt.label'),
            type: 'keybind',
            keybindOptions: [
              {
                value: 'hotkey',
                label: t(
                  'plugins.cinema-mode.menu.hotkey.prompt.keybind-label',
                ),
                default: config.hotkey,
              },
            ],
            ...promptOptions(),
          },
          window,
        );

        if (output && output[0]) {
          const { value, accelerator } = output[0];
          setConfig({ [value]: accelerator });
          item.checked = Boolean(accelerator);
        } else {
          item.checked = !item.checked;
        }
      },
    },
  ];
};
