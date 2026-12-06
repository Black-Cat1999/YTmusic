export interface PlayerBarCinemaButtonProps {
  isOpen: boolean;
  label: string;
  onClick: () => void;
}

export const PlayerBarCinemaButton = (props: PlayerBarCinemaButtonProps) => (
  <button
    aria-label={props.label}
    aria-pressed={props.isOpen}
    class="pear-cinema-trigger-btn"
    data-active={props.isOpen ? 'true' : 'false'}
    on:click={(e) => {
      e.preventDefault();
      e.stopPropagation();
      props.onClick();
    }}
    title={props.label}
    type="button"
  >
    <svg
      fill="none"
      height="20"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="1.6"
      viewBox="0 0 24 24"
      width="20"
    >
      <circle cx="5" cy="15" fill="currentColor" r="1.4" stroke="none" />
      <circle cx="11" cy="8" fill="currentColor" r="1.8" stroke="none" />
      <circle cx="19" cy="12" fill="currentColor" r="1.4" stroke="none" />
      <path d="M5 15L11 8L19 12" opacity="0.7" />
      <path d="M11 4V12M7 8H15" opacity="0.85" stroke-width="1.2" />
    </svg>
  </button>
);

export interface SongMenuCinemaItemProps {
  label: string;
  onClick: () => void;
}

export const SongMenuCinemaItem = (props: SongMenuCinemaItemProps) => (
  <a
    class="yt-simple-endpoint style-scope ytmusic-menu-navigation-item-renderer"
    id="navigation-endpoint"
    on:click={(e) => {
      e.preventDefault();
      e.stopPropagation();
      props.onClick();
    }}
    tabindex={-1}
  >
    <div class="icon ytmd-menu-item style-scope ytmusic-menu-navigation-item-renderer">
      <svg
        class="style-scope yt-icon"
        fill="none"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="1.6"
        style={{
          'display': 'block',
          'height': '100%',
          'pointer-events': 'none',
          'width': '100%',
        }}
        viewBox="0 0 24 24"
      >
        <circle cx="5" cy="15" fill="currentColor" r="1.5" stroke="none" />
        <circle cx="11" cy="8" fill="currentColor" r="1.9" stroke="none" />
        <circle cx="19" cy="12" fill="currentColor" r="1.5" stroke="none" />
        <path d="M5 15L11 8L19 12" />
      </svg>
    </div>
    <div
      class="text style-scope ytmusic-menu-navigation-item-renderer"
      id="ytmcustom-cinema-mode"
    >
      {props.label}
    </div>
  </a>
);
