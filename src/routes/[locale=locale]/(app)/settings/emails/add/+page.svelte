<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { page } from "$app/state";
  import { route } from "#lib/ROUTES.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import { addSecondaryEmailForm } from "#lib/api/secondary-emails.remote.js";
  import { addSecondaryEmailSchema } from "#lib/api/secondary-emails.schema.js";

  const next = $derived(page.url.searchParams.get("next") ?? "");

  // Track if form has been validated (after first blur or submit attempt)
  let hasValidated = $state(false);

  function handleBlur() {
    hasValidated = true;
    // Client-side only: a server validate() still in flight when the form submits
    // would overwrite the submission's issues (e.g. "already your primary email")
    // validate() may reject if the form unmounts during navigation (e.g. after submit redirect)
    void addSecondaryEmailForm.validate({ preflightOnly: true }).catch(() => {});
  }

  function handleInput() {
    // Only validate on input after initial validation (reward early, validate late)
    if (hasValidated) {
      void addSecondaryEmailForm.validate({ preflightOnly: true }).catch(() => {});
    }
  }
</script>

<Card.Root>
  <Card.Header>
    <Card.Title>{$LL.secondaryEmail.addEmail()}</Card.Title>
  </Card.Header>
  <Card.Content>
    <Alert.Root class="mb-4">
      <Alert.Description>{$LL.secondaryEmail.infoExpiring()}</Alert.Description>
    </Alert.Root>

    <form {...addSecondaryEmailForm.preflight(addSecondaryEmailSchema)} class="space-y-4">
      {#if next}<input {...addSecondaryEmailForm.fields.next.as("hidden", next)} />{/if}
      <div class="space-y-2">
        <Label for="email">{$LL.secondaryEmail.emailAddress()}</Label>
        <Input
          {...addSecondaryEmailForm.fields.email.as("email")}
          id="email"
          placeholder={$LL.secondaryEmail.emailPlaceholder()}
          autocomplete="email"
          autocapitalize="none"
          autocorrect="off"
          onblur={handleBlur}
          oninput={handleInput}
        />
        {#each addSecondaryEmailForm.fields.email.issues() as issue, i (i)}
          <p class="text-sm text-destructive" data-testid="add-email-error">{issue.message}</p>
        {/each}
      </div>

      <Button type="submit" class="w-full" data-testid="submit-add-email" disabled={!!addSecondaryEmailForm.pending}>
        {$LL.secondaryEmail.addAndVerify()}
      </Button>

      <Button
        variant="outline"
        href={`${route("/[locale=locale]/settings/account", { locale: $locale })}${next ? `?next=${encodeURIComponent(next)}` : ""}#emails`}
        class="w-full"
      >
        {$LL.auth.passkey.cancel()}
      </Button>
    </form>
  </Card.Content>
</Card.Root>
