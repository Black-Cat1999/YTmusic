import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import { backend } from './backend';
import { onMenu } from './menu';
import { renderer } from './renderer';
import style from './style.css?inline';
import { DEFAULT_CINEMA_MODE_CONFIG, type CinemaModeConfig } from './types';

export default createPlugin<
  typeof backend,
  unknown,
  typeof renderer,
  CinemaModeConfig
>({
  name: () => t('plugins.cinema-mode.name'),
  description: () => t('plugins.cinema-mode.description'),
  restartNeeded: false,
  config: DEFAULT_CINEMA_MODE_CONFIG,

  menu: onMenu,
  backend,
  renderer,
  stylesheets: [style],
});
