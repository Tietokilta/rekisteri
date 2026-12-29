<script lang="ts">
  import { page } from "$app/state";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { formatDate as formatDateUtil } from "#lib/utils.js";
  import { route } from "#lib/ROUTES.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Item from "#lib/components/ui/item/index.js";
  import SettingsSection from "#lib/components/settings/settings-section.svelte";
  import ConfirmDialog from "#lib/components/confirm-dialog.svelte";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import Mail from "@lucide/svelte/icons/mail";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import Clock from "@lucide/svelte/icons/clock";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import Star from "@lucide/svelte/icons/star";
  import EllipsisVertical from "@lucide/svelte/icons/ellipsis-vertical";
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";

  import {
    deleteSecondaryEmailForm,
    reverifySecondaryEmailForm,
    changePrimaryEmailForm,
  } from "#lib/api/secondary-emails.remote.js";
  import type { SecondaryEmail } from "#lib/server/db/schema.js";

  let { data }: { data: { primaryEmail: string; emails: SecondaryEmail[] } } = $props();

  const next = $derived(page.url.searchParams.get("next") ?? "");

  function getEmailStatus(email: SecondaryEmail): "unverified" | "expired" | "verified" {
    if (!email.verifiedAt) return "unverified";
    if (email.expiresAt && email.expiresAt < new Date()) return "expired";
    return "verified";
  }

  function formatDate(date: Date | null): string {
    if (!date) return "";
    return formatDateUtil(new Date(date), $locale);
  }

  // The address a confirmation dialog is open for
  let deleteTarget = $state<SecondaryEmail | null>(null);
  let deleteOpen = $state(false);
  let primaryTarget = $state<SecondaryEmail | null>(null);
  let primaryOpen = $state(false);
</script>

<SettingsSection id="emails" title={$LL.settings.emails.title()} description={$LL.secondaryEmail.manageDescription()}>
  {#snippet action()}
    <Button
      variant="outline"
      href={`${route("/[locale=locale]/settings/emails/add", { locale: $locale })}${next ? `?next=${encodeURIComponent(next)}` : ""}`}
      data-testid="add-secondary-email"
    >
      + {$LL.secondaryEmail.addEmail()}
    </Button>
  {/snippet}
  <div class="space-y-3">
    <!-- Primary Email -->
    <Item.Root variant="muted" size="sm" data-testid="primary-email">
      <Item.Media variant="icon">
        <Mail class="text-muted-foreground" />
      </Item.Media>
      <Item.Content>
        <Item.Title class="font-normal">
          {data.primaryEmail}
        </Item.Title>
        <Item.Description class="flex items-center gap-1">
          <Star class="size-3 fill-current text-amber-500" />
          <span>{$LL.secondaryEmail.primaryDescription()}</span>
        </Item.Description>
      </Item.Content>
    </Item.Root>

    <!-- Secondary Emails -->
    {#if data.emails.length > 0}
      {#each data.emails as email (email.id)}
        {const reverifyForm = $derived(reverifySecondaryEmailForm.for(email.id))}
        {const status = $derived(getEmailStatus(email))}

        <Item.Root variant="outline" size="sm" data-testid={`email-row-${email.email}`}>
          <Item.Media variant="icon">
            <Mail class="text-muted-foreground" />
          </Item.Media>
          <Item.Content>
            <Item.Title class="font-normal">
              <span class="break-all">{email.email}</span>
            </Item.Title>
            <Item.Description>
              <span class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <!-- Status indicator -->
                {#if status === "verified"}
                  <span class="flex items-center gap-1 text-green-700 dark:text-green-500">
                    <CircleCheck class="size-3" />
                    {$LL.secondaryEmail.status.verified()}
                  </span>
                {:else if status === "expired"}
                  <span class="flex items-center gap-1 text-destructive">
                    <CircleAlert class="size-3" />
                    {$LL.secondaryEmail.status.expired()}
                  </span>
                {:else}
                  <span class="flex items-center gap-1 text-muted-foreground">
                    <Clock class="size-3" />
                    {$LL.secondaryEmail.status.unverified()}
                  </span>
                {/if}

                <!-- Domain -->
                <span class="text-muted-foreground">{email.domain}</span>

                <!-- Expiration date (only show if expiring/expired) -->
                {#if email.expiresAt}
                  <span class="text-muted-foreground">
                    {$LL.secondaryEmail.expiresAt()}: {formatDate(email.expiresAt)}
                  </span>
                {/if}
              </span>
            </Item.Description>
          </Item.Content>
          <Item.Actions>
            <!-- Make Primary button (only for verified) -->
            {#if status === "verified"}
              <Button
                variant="outline"
                size="sm"
                aria-label={$LL.secondaryEmail.makePrimary()}
                data-testid="make-primary-email"
                onclick={() => {
                  primaryTarget = email;
                  primaryOpen = true;
                }}
              >
                <Star class="size-4" />
                <span class="hidden sm:inline">{$LL.secondaryEmail.makePrimary()}</span>
              </Button>
            {/if}

            <!-- Actions dropdown -->
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                {#snippet child({ props })}
                  <Button {...props} variant="ghost" size="sm" class="size-8 p-0" data-testid="email-actions-menu">
                    <EllipsisVertical class="size-4" />
                    <span class="sr-only">{$LL.common.actions()}</span>
                  </Button>
                {/snippet}
              </DropdownMenu.Trigger>
              <DropdownMenu.Content align="end">
                {#if status === "expired" || status === "unverified"}
                  <form class="contents" {...reverifyForm}>
                    <input {...reverifyForm.fields.emailId.as("hidden", email.id)} />
                    {#if next}<input {...reverifyForm.fields.next.as("hidden", next)} />{/if}
                    <DropdownMenu.Item
                      disabled={!!reverifyForm.pending}
                      data-testid="reverify-email"
                      onclick={(e) => {
                        e.preventDefault();
                        const form = e.currentTarget.closest("form");
                        if (form) form.requestSubmit();
                      }}
                    >
                      <RefreshCw class="size-4" />
                      {$LL.secondaryEmail.reverify()}
                    </DropdownMenu.Item>
                  </form>
                {/if}

                <DropdownMenu.Item
                  variant="destructive"
                  onclick={() => {
                    deleteTarget = email;
                    deleteOpen = true;
                  }}
                >
                  <Trash2 class="size-4" />
                  {$LL.secondaryEmail.delete()}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          </Item.Actions>
        </Item.Root>
      {/each}
    {/if}
  </div>
</SettingsSection>

<ConfirmDialog
  bind:open={deleteOpen}
  title={$LL.secondaryEmail.deleteTitle()}
  description={deleteTarget?.verifiedAt
    ? $LL.secondaryEmail.deleteVerifiedDescription({ email: deleteTarget.email })
    : $LL.secondaryEmail.deleteDescription({ email: deleteTarget?.email ?? "" })}
>
  {#snippet action()}
    {#if deleteTarget}
      {const deleteForm = $derived(deleteSecondaryEmailForm.for(deleteTarget.id))}
      <form
        {...deleteForm.enhance(async ({ submit }) => {
          // The form refreshes the page data itself
          await submit();
          deleteOpen = false;
        })}
      >
        <input {...deleteForm.fields.emailId.as("hidden", deleteTarget.id)} />
        <Button type="submit" variant="destructive" class="w-full" disabled={!!deleteForm.pending}>
          {$LL.common.delete()}
        </Button>
      </form>
    {/if}
  {/snippet}
</ConfirmDialog>

<ConfirmDialog
  bind:open={primaryOpen}
  title={$LL.secondaryEmail.makePrimaryTitle()}
  description={$LL.secondaryEmail.makePrimaryDescription({ email: primaryTarget?.email ?? "" })}
>
  {#snippet action()}
    {#if primaryTarget}
      {const changePrimaryForm = $derived(changePrimaryEmailForm.for(primaryTarget.id))}
      <form
        {...changePrimaryForm.enhance(async ({ submit }) => {
          await submit();
          primaryOpen = false;
        })}
      >
        <input {...changePrimaryForm.fields.emailId.as("hidden", primaryTarget.id)} />
        <Button type="submit" class="w-full" disabled={!!changePrimaryForm.pending}>
          {$LL.secondaryEmail.makePrimary()}
        </Button>
      </form>
    {/if}
  {/snippet}
</ConfirmDialog>
