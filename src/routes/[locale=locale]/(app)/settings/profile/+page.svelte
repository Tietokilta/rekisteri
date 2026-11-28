<script lang="ts">
  import { tick, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { Input } from "#lib/components/ui/input/index.js";
  import type { PageServerData } from "./$types";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { Switch } from "#lib/components/ui/switch/index.js";
  import { saveUserInfo } from "../../data.remote";
  import { REQUIRED_FIELD_MESSAGE, userInfoSchema } from "../../schema";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import * as NativeSelect from "#lib/components/ui/native-select/index.js";
  import { toast } from "svelte-sonner";
  import { route } from "#lib/ROUTES.js";
  import WrapTranslation from "#lib/components/wrap-translation.svelte";
  import { resolveNext } from "#lib/utils/next.js";
  import SignOutOtherDevices from "#lib/components/sign-out-other-devices.svelte";

  let { data }: { data: PageServerData } = $props();

  // Set when the user came here from another task, e.g. buying a membership
  const next = $derived(resolveNext(page.url.searchParams.get("next"), $locale));

  // Initialize form fields once when component mounts
  // Using untrack to prevent re-running when form fields change
  $effect(() => {
    untrack(() => {
      saveUserInfo.fields.set({
        firstNames: data.user.firstNames ?? "",
        lastName: data.user.lastName ?? "",
        preferredName: data.user.preferredName ?? "",
        homeMunicipality: data.user.homeMunicipality ?? "",
        preferredLanguage: data.user.preferredLanguage ?? "unspecified",
        isAllowedEmails: data.user.isAllowedEmails,
      });
    });
  });

  // Track if form has been validated (after first blur or submit attempt)
  // "Reward early, validate late" pattern
  let hasValidated = $state(false);

  function handleBlur() {
    hasValidated = true;
    saveUserInfo.validate();
  }

  // A failed preflight blocks the submit without any announcement, so after a
  // save attempt validate every field and move focus to the first invalid one
  async function handleSaveClick() {
    hasValidated = true;
    await saveUserInfo.validate({ all: true, preflightOnly: true });
    await tick();
    document.querySelector<HTMLElement>('#profile-form [aria-invalid="true"]')?.focus();
  }

  function issueMessage(message: string) {
    return message === REQUIRED_FIELD_MESSAGE ? $LL.common.fieldRequired() : message;
  }

  function handleInput() {
    // Only validate on input after initial validation
    if (hasValidated) {
      saveUserInfo.validate();
    }
  }
</script>

<Card.Root>
  <Card.Header>
    <Card.Title><h1>{$LL.settings.profile.title()}</h1></Card.Title>
    <Card.Description>{$LL.settings.profile.description()}</Card.Description>
  </Card.Header>
  <Card.Content>
    <form
      {...saveUserInfo.preflight(userInfoSchema).enhance(async ({ submit }) => {
        try {
          // Resolves false when validation fails, so stay on the page to show the errors
          if (!(await submit())) return;
          toast.success($LL.user.saveSuccess());
          if (next) {
            await goto(next);
          }
        } catch {
          toast.error($LL.user.saveError());
        }
      })}
      id="profile-form"
      class="flex flex-col gap-4"
      novalidate
    >
      <div class="space-y-2">
        <Label>
          {#snippet child({ props })}
            <span {...props}>{$LL.user.email()}</span>
          {/snippet}
        </Label>
        <p class="text-sm text-muted-foreground">
          <WrapTranslation message={$LL.settings.profile.emailManagement()}>
            {#snippet children(infix)}
              <a
                href={route("/[locale=locale]/settings/emails", { locale: $locale })}
                class="text-primary underline underline-offset-4 hover:text-primary/80"
              >
                {infix}
              </a>
            {/snippet}
          </WrapTranslation>
        </p>
      </div>

      <div class="space-y-2">
        <Label for="firstNames">{$LL.user.firstNames()}</Label>
        <Input
          {...saveUserInfo.fields.firstNames.as("text")}
          id="firstNames"
          autocomplete="given-name"
          required
          onblur={handleBlur}
          oninput={handleInput}
          aria-describedby="firstNames-error"
          data-testid="firstNames-input"
        />
        {#each saveUserInfo.fields.firstNames.issues() as issue, i (i)}
          <p id="firstNames-error" class="text-sm text-destructive" data-testid="firstNames-error">
            {issueMessage(issue.message)}
          </p>
        {/each}
      </div>

      <div class="space-y-2">
        <Label for="preferredName">{$LL.user.preferredName()}</Label>
        <p class="text-sm text-muted-foreground">{$LL.user.preferredNameDescription()}</p>
        <Input
          {...saveUserInfo.fields.preferredName.as("text")}
          id="preferredName"
          autocomplete="nickname"
          placeholder={data.user.firstNames ?? ""}
          onblur={handleBlur}
          oninput={handleInput}
          data-testid="preferredName-input"
        />
        {#each saveUserInfo.fields.preferredName.issues() as issue, i (i)}
          <p class="text-sm text-destructive" data-testid="preferredName-error">{issue.message}</p>
        {/each}
      </div>

      <div class="space-y-2">
        <Label for="lastName">{$LL.user.lastName()}</Label>
        <Input
          {...saveUserInfo.fields.lastName.as("text")}
          id="lastName"
          autocomplete="family-name"
          required
          onblur={handleBlur}
          oninput={handleInput}
          aria-describedby="lastName-error"
          data-testid="lastName-input"
        />
        {#each saveUserInfo.fields.lastName.issues() as issue, i (i)}
          <p id="lastName-error" class="text-sm text-destructive" data-testid="lastName-error">
            {issueMessage(issue.message)}
          </p>
        {/each}
      </div>

      <div class="space-y-2">
        <Label for="homeMunicipality">{$LL.user.homeMunicipality()}</Label>
        <Input
          {...saveUserInfo.fields.homeMunicipality.as("text")}
          id="homeMunicipality"
          autocomplete="address-level2"
          required
          onblur={handleBlur}
          oninput={handleInput}
          aria-describedby="homeMunicipality-error"
          data-testid="homeMunicipality-input"
        />
        {#each saveUserInfo.fields.homeMunicipality.issues() as issue, i (i)}
          <p id="homeMunicipality-error" class="text-sm text-destructive" data-testid="homeMunicipality-error">
            {issueMessage(issue.message)}
          </p>
        {/each}
      </div>

      <div class="space-y-2">
        <Label for="preferredLanguage">{$LL.user.preferredLanguage()}</Label>
        <p class="text-sm text-muted-foreground">{$LL.user.preferredLanguageDescription()}</p>
        <NativeSelect.Root
          {...saveUserInfo.fields.preferredLanguage.as("select")}
          id="preferredLanguage"
          autocomplete="language"
          class="w-full"
        >
          <NativeSelect.Option value="unspecified">
            {$LL.user.preferredLanguageOptions.unspecified()}
          </NativeSelect.Option>
          <NativeSelect.Option value="finnish">{$LL.user.preferredLanguageOptions.finnish()}</NativeSelect.Option>
          <NativeSelect.Option value="english">{$LL.user.preferredLanguageOptions.english()}</NativeSelect.Option>
        </NativeSelect.Root>
        {#each saveUserInfo.fields.preferredLanguage.issues() as issue, i (i)}
          <p class="text-sm text-destructive">{issue.message}</p>
        {/each}
      </div>

      <div class="flex flex-row items-center justify-between rounded-lg border p-4">
        <div class="space-y-0.5">
          <Label for="isAllowedEmails">{$LL.user.allowEmails()}</Label>
          <p class="text-sm text-muted-foreground">{$LL.user.allowEmailsDescription()}</p>
        </div>
        <Switch {...saveUserInfo.fields.isAllowedEmails.as("checkbox")} id="isAllowedEmails" />
      </div>

      <Button type="submit" disabled={!!saveUserInfo.pending} onclick={handleSaveClick}>{$LL.common.save()}</Button>
    </form>
  </Card.Content>
</Card.Root>

<div class="mt-6">
  <SignOutOtherDevices count={data.otherSessions} />
</div>
