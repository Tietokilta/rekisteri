<script lang="ts">
  const {
    logoUrl,
    logoDarkUrl,
    compact = false,
  }: { logoUrl: string; logoDarkUrl: string; compact?: boolean } = $props();
</script>

<svg
  aria-hidden="true"
  viewBox="0 0 270 170"
  class={[
    "absolute -z-10 text-primary",
    compact
      ? "top-1/2 -right-1 w-22 -translate-y-1/2"
      : "-top-1 -right-2 w-[39%] max-w-64 sm:top-1/2 sm:right-4 sm:-translate-y-1/2",
  ]}
>
  <defs>
    <linearGradient id="membership-card" x2="1" y2="1" color="var(--guild-accent, currentColor)">
      <stop stop-color="color-mix(in srgb, currentColor 76%, white)" />
      <stop offset=".5" stop-color="currentColor" />
      <stop offset="1" stop-color="color-mix(in srgb, currentColor 75%, black)" />
    </linearGradient>
  </defs>
  <g transform="rotate(10 150 85)">
    <rect x="68" y="34" width="160" height="101" rx="11" fill="currentColor" opacity=".18" />
    <path d="M68 53h160v17H68z" fill="currentColor" opacity=".3" />
  </g>
  <g transform="rotate(-12 135 90)">
    <rect x="44" y="44" width="160" height="101" rx="11" fill="currentColor" opacity=".14" />
    <rect x="44" y="38" width="160" height="101" rx="11" fill="url(#membership-card)" class="dark:stroke-white/30" />
    <g fill="none" stroke="var(--card-ink, var(--background))" stroke-width=".8" opacity=".5">
      {#each Array(17) as _, i (i)}
        <path d={`M${77 + i * 6} 139 Q${166 - i} ${131 - i * 2} 204 ${49 + i * 5}`} />
      {/each}
    </g>
    <circle cx="80" cy="69" r="20" fill="var(--background)" />
    <path d="M62 105v-4h39v4zm0 10v-4h60v4z" fill="var(--card-ink, var(--background))" opacity=".86" />
    <image href={logoUrl} x="65" y="54" width="30" height="30" class="dark:hidden" />
    <image href={logoDarkUrl} x="65" y="54" width="30" height="30" class="hidden dark:block" />
  </g>
  <g fill="currentColor">
    <path d="M38 20q0 15 15 15-15 0-15 15 0-15-15-15 15 0 15-15M230 95q0 11 11 11-11 0-11 11 0-11-11-11 11 0 11-11" />
    <circle cx="23" cy="67" r="3" /><circle cx="245" cy="83" r="3" />
  </g>
</svg>
