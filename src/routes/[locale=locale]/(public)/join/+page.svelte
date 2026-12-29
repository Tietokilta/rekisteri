<script lang="ts">
  import type { PageProps } from "./$types";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { route } from "#lib/ROUTES.js";
  import { formatDateRange, formatPrice } from "#lib/utils.js";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Clock from "@lucide/svelte/icons/clock";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import GraduationCap from "@lucide/svelte/icons/graduation-cap";
  import MembershipIllustration from "./membership-illustration.svelte";

  const { data }: PageProps = $props();
  const rulesUrl = $derived(data.customizations.organizationRulesUrl[$locale]);
  const purchaseHref = $derived(route("/[locale=locale]/new", { locale: $locale }));
</script>

<svelte:head>
  <title>{$LL.join.title()} · {data.customizations.organizationName[$locale]}</title>
</svelte:head>

<div
  class={[
    "mx-auto max-w-3xl space-y-6 px-4 py-6 sm:space-y-8 sm:py-10",
    data.customizations.accentColor &&
      "[--primary:var(--guild-accent)] dark:[--card-ink:white] dark:[--primary:color-mix(in_srgb,var(--guild-accent)_60%,white)]",
  ]}
  style:--guild-accent={data.customizations.accentColor}
  data-sveltekit-preload-data="false"
>
  <div class="relative isolate overflow-hidden rounded-2xl bg-primary/6 p-5 sm:p-8">
    <MembershipIllustration logoUrl={data.customizations.logoUrl} logoDarkUrl={data.customizations.logoDarkUrl} />
    <p class="mb-1.5 max-w-2/3 text-sm font-medium text-foreground/75">
      {data.customizations.organizationName[$locale]}
    </p>
    <h1 class="max-w-2/3 text-3xl font-bold tracking-tight text-balance sm:text-4xl">{$LL.join.title()}</h1>
    <div class="mt-4 flex flex-wrap items-center gap-x-1.5 text-sm">
      {#if !data.signedIn}<span>{$LL.join.existing()}</span>{/if}
      <a
        class="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline dark:text-foreground"
        href={route("/[locale=locale]", { locale: $locale })}
      >
        {data.signedIn ? $LL.join.manage() : $LL.join.renew()}
        <ArrowRight class="size-4" />
      </a>
    </div>
  </div>

  {#each data.periods as options (options[0]?.id)}
    {const period = $derived(options[0])}
    {#if period}
      <section>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 class="text-xl font-bold tracking-tight">{$LL.membership.select()}</h2>
          <p class="flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarDays class="size-4" />
            {formatDateRange(period.startTime, period.endTime, $locale)}
          </p>
        </div>
        <div class="space-y-3">
          {#each options as option (option.id)}
            <a
              href={option.price ? `${purchaseHref}?membership=${encodeURIComponent(option.id)}` : undefined}
              class={[
                "group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl border bg-card p-4 text-card-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:gap-x-6 sm:p-5",
                option.price && "hover:border-primary hover:bg-primary/5",
              ]}
            >
              <h3 class="text-base font-bold wrap-anywhere sm:text-lg">{option.name[$locale]}</h3>
              {#if option.price}
                <span class="flex items-center gap-2 font-semibold whitespace-nowrap tabular-nums sm:gap-4 sm:text-lg">
                  {formatPrice(option.price.cents, option.price.currency, $locale)}
                  <ChevronRight
                    class="size-5 text-primary transition-transform group-hover:translate-x-0.5 dark:text-foreground"
                  />
                </span>
              {:else}
                <span class="text-sm text-muted-foreground">{$LL.membership.priceUnavailable()}</span>
              {/if}
              {#if option.description?.[$locale]}
                <p
                  class="col-span-2 max-w-prose text-sm leading-snug wrap-anywhere text-foreground/75 sm:leading-relaxed"
                >
                  {option.description[$locale]}
                </p>
              {/if}
              {#if option.requiresStudentVerification}
                <p class="col-span-2 mt-1 flex items-start gap-2 text-sm">
                  <GraduationCap class="mt-0.5 size-4 shrink-0" />
                  {$LL.join.studentEmail()}
                </p>
              {/if}
            </a>
          {/each}
        </div>
      </section>
    {/if}
  {:else}
    <p class="text-muted-foreground">{data.signedIn ? $LL.membership.noAvailableMemberships() : $LL.join.closed()}</p>
  {/each}

  {#if data.periods.some((options) => options.some((option) => !option.price))}
    <a
      class="text-sm font-medium underline underline-offset-4"
      href={route("/[locale=locale]/join", { locale: $locale })}
      data-sveltekit-reload
    >
      {$LL.join.retry()}
    </a>
  {/if}
  <div class="space-y-3 text-sm text-muted-foreground">
    {#if data.periods.length}
      <p class="flex items-start gap-2"><Clock class="mt-0.5 size-4 shrink-0" /> {$LL.join.approval()}</p>
    {/if}
    {#if rulesUrl}
      <a
        href={rulesUrl}
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-2 underline-offset-4 hover:text-foreground hover:underline"
      >
        <ExternalLink class="size-4 shrink-0" />
        {$LL.membership.moreInfoInBylaws()}
      </a>
    {/if}
  </div>
</div>
