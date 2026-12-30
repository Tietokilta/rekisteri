<script lang="ts">
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import MembershipIllustration from "../join/membership-illustration.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import type { PageProps } from "./$types";
  import { route } from "#lib/ROUTES.js";
  import { signIn } from "./data.remote";
  import { signInSchema } from "./schema";

  const { data }: PageProps = $props();
</script>

<div class="my-8 flex flex-1 flex-col items-center gap-4 p-4">
  <h1 class="font-mono text-lg">{$LL.auth.signInOrCreateAccount()}</h1>
  {#if data.selection}
    <div class="flex w-full max-w-xs items-center justify-between gap-2 rounded-lg bg-muted px-4 py-3 text-sm">
      <strong>{data.selection.name}</strong>
      <a class="underline underline-offset-4" href={route("/[locale=locale]/join", { locale: $locale })}>
        {$LL.join.change()}
      </a>
    </div>
  {/if}
  <p class="max-w-xs text-center text-sm text-balance text-muted-foreground">
    {data.selection?.student ? $LL.join.signInEmail() : $LL.auth.signInDescription()}
  </p>
  <form {...signIn.preflight(signInSchema)} class="flex w-full max-w-xs flex-col gap-4">
    <p>
      <Label for="email">{$LL.auth.email()}</Label>
      <Input
        {...signIn.fields.email.as("email")}
        id="email"
        autocomplete="email"
        autocapitalize="none"
        autocorrect="off"
        placeholder="member@kilta.fi"
        required
      />
    </p>
    <Button type="submit" disabled={!!signIn.pending}>{$LL.auth.continue()}</Button>
  </form>
  {#each signIn.fields.allIssues() as issue, i (i)}
    <p class="text-sm text-destructive">{issue.message}</p>
  {/each}
  {#if data.browse}
    <a
      class={[
        "group mt-3 flex w-full max-w-xs items-center gap-2 rounded-xl border border-primary/15 bg-primary/5 py-3 pr-4 pl-1 transition-colors hover:border-primary/35 hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-4",
        data.customizations.accentColor &&
          "[--primary:var(--guild-accent)] dark:[--card-ink:white] dark:[--primary:color-mix(in_srgb,var(--guild-accent)_60%,white)]",
      ]}
      style:--guild-accent={data.customizations.accentColor}
      href={route("/[locale=locale]/join", { locale: $locale })}
      data-sveltekit-preload-data="false"
    >
      <span class="relative isolate h-14 w-20 shrink-0">
        <MembershipIllustration
          compact
          logoUrl={data.customizations.logoUrl}
          logoDarkUrl={data.customizations.logoDarkUrl}
        />
      </span>
      <span class="flex-1">
        <strong class="block text-sm font-semibold">{$LL.join.title()}</strong>
        <span class="mt-0.5 block text-xs text-balance text-muted-foreground">{$LL.join.browse()}</span>
      </span>
      <ArrowRight
        aria-hidden="true"
        class="size-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1"
      />
    </a>
  {/if}
</div>
