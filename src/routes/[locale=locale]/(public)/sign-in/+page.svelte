<script lang="ts">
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
    <a class="text-sm underline underline-offset-4" href={route("/[locale=locale]/join", { locale: $locale })}>
      {$LL.join.browse()}
    </a>
  {/if}
</div>
