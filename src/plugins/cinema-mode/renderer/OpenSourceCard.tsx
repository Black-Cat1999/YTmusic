import appPreviewImg from '../assets/app-preview.jpg?inline';

export interface SidebarOpenSourceItemProps {
  active: boolean;
  onClick: () => void;
}

export const SidebarOpenSourceItem = (props: SidebarOpenSourceItemProps) => (
  <button
    aria-label="Open Source Project on GitHub"
    class="pcm-guide-entry-btn"
    data-active={props.active ? 'true' : 'false'}
    on:click={(e) => {
      e.preventDefault();
      e.stopPropagation();
      props.onClick();
    }}
    title="Open Source Project · Star on GitHub (Black-Cat1999)"
    type="button"
  >
    <svg
      aria-hidden="true"
      class="pcm-guide-icon"
      fill="currentColor"
      height="22"
      viewBox="0 0 24 24"
      width="22"
    >
      <path d="M12 2C6.475 2 2 6.475 2 12a9.994 9.994 0 0 0 6.838 9.488c.5.087.687-.213.687-.476 0-.237-.013-1.024-.013-1.862-2.512.463-3.162-.612-3.362-1.175-.113-.288-.6-1.175-1.025-1.413-.35-.187-.85-.65-.013-.662.788-.013 1.35.725 1.538 1.025.9 1.512 2.338 1.087 2.912.825.088-.65.35-1.087.638-1.337-2.225-.25-4.55-1.113-4.55-4.938 0-1.088.387-1.987 1.025-2.688-.1-.25-.45-1.275.1-2.65 0 0 .837-.262 2.75 1.026a9.28 9.28 0 0 1 2.5-.338c.85 0 1.7.112 2.5.337 1.912-1.3 2.75-1.024 2.75-1.024.55 1.375.2 2.4.1 2.65.637.7 1.025 1.587 1.025 2.687 0 3.838-2.337 4.688-4.562 4.938.362.312.675.912.675 1.85 0 1.337-.013 2.412-.013 2.75 0 .262.188.574.688.474A10.016 10.016 0 0 0 22 12c0-5.525-4.475-10-10-10z" />
    </svg>
    <span class="pcm-guide-label">GitHub ⭐</span>
  </button>
);

export interface OpenSourceCardProps {
  onOpenGitHub: () => void;
  onStarGitHub: () => void;
}

export const OpenSourceCard = (props: OpenSourceCardProps) => (
  <section aria-label="Open Source Project" class="pcm-oss-card">
    <div class="pcm-oss-content">
      <h2 class="pcm-oss-title">Open Source Project</h2>
      <p class="pcm-oss-desc">
        We have made this project open source and available on GitHub. Feel free
        to contribute! Don&apos;t forget to star us on GitHub! ✨
      </p>
      <div class="pcm-oss-actions">
        <button
          class="pcm-oss-btn"
          on:click={(e) => {
            e.preventDefault();
            e.stopPropagation();
            props.onOpenGitHub();
          }}
          type="button"
        >
          <svg
            aria-hidden="true"
            fill="currentColor"
            height="17"
            viewBox="0 0 24 24"
            width="17"
          >
            <path d="M12 2C6.475 2 2 6.475 2 12a9.994 9.994 0 0 0 6.838 9.488c.5.087.687-.213.687-.476 0-.237-.013-1.024-.013-1.862-2.512.463-3.162-.612-3.362-1.175-.113-.288-.6-1.175-1.025-1.413-.35-.187-.85-.65-.013-.662.788-.013 1.35.725 1.538 1.025.9 1.512 2.338 1.087 2.912.825.088-.65.35-1.087.638-1.337-2.225-.25-4.55-1.113-4.55-4.938 0-1.088.387-1.987 1.025-2.688-.1-.25-.45-1.275.1-2.65 0 0 .837-.262 2.75 1.026a9.28 9.28 0 0 1 2.5-.338c.85 0 1.7.112 2.5.337 1.912-1.3 2.75-1.024 2.75-1.024.55 1.375.2 2.4.1 2.65.637.7 1.025 1.587 1.025 2.687 0 3.838-2.337 4.688-4.562 4.938.362.312.675.912.675 1.85 0 1.337-.013 2.412-.013 2.75 0 .262.188.574.688.474A10.016 10.016 0 0 0 22 12c0-5.525-4.475-10-10-10z" />
          </svg>
          <span>View on GitHub</span>
        </button>

        <button
          class="pcm-oss-btn pcm-oss-btn-star"
          on:click={(e) => {
            e.preventDefault();
            e.stopPropagation();
            props.onStarGitHub();
          }}
          title="Star YTmusic repository on GitHub"
          type="button"
        >
          <span>Star</span>
          <span aria-hidden="true">⭐</span>
        </button>
      </div>
    </div>

    <div
      class="pcm-oss-preview"
      on:click={(e) => {
        e.preventDefault();
        e.stopPropagation();
        props.onOpenGitHub();
      }}
      role="button"
      tabindex={0}
      title="Open GitHub profile (Black-Cat1999)"
    >
      <img
        alt="Pear Desktop Cinema Mode Preview"
        class="pcm-oss-preview-img"
        src={appPreviewImg}
      />
    </div>
  </section>
);
