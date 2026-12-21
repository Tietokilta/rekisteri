<script lang="ts">
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { page } from "$app/state";
  import LanguageToggle from "#lib/components/language-toggle.svelte";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { signOut } from "#lib/api/auth.remote.js";
  import { getMainNavItems, getSettingsNavItems, getAdminNavSections, type NavItem } from "#lib/navigation.js";

  // Icons from @lucide/svelte
  import Menu from "@lucide/svelte/icons/menu";
  import Settings from "@lucide/svelte/icons/settings";
  import LogOut from "@lucide/svelte/icons/log-out";
  import X from "@lucide/svelte/icons/x";
  import Languages from "@lucide/svelte/icons/languages";

  import { hasAdminAccess, type AdminRole } from "#lib/shared/enums.js";

  interface Props {
    user: {
      email: string;
      firstNames?: string | null;
      lastName?: string | null;
      adminRole: AdminRole;
    };
  }

  let { user }: Props = $props();

  let open = $state(false);

  // Navigation items from shared module
  const mainNavItems = $derived(getMainNavItems($locale, $LL));
  const settingsNavItems = $derived(getSettingsNavItems($locale, $LL, Boolean(page.data.hasGroups)));
  const adminNavSections = $derived(getAdminNavSections($locale, $LL, Boolean(page.data.oidcEnabled)));
  const adminRoleLabel = $derived(
    user.adminRole === "admin" ? $LL.admin.users.table.roleAdmin() : $LL.admin.users.table.roleReadonly(),
  );

  function isActive(href: string): boolean {
    return page.url.pathname === href;
  }

  function handleNavClick() {
    open = false;
  }
</script>

{#snippet navigationMenu(items: NavItem[], label?: string)}
  <ul aria-label={label} class="flex flex-col gap-1">
    {#each items as item (item.href)}
      <li>
        <a
          href={item.href}
          onclick={handleNavClick}
          class="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent {isActive(
            item.href,
          )
            ? 'bg-accent text-accent-foreground'
            : 'text-muted-foreground'}"
        >
          <item.icon class="size-5" />
          <span>{item.title}</span>
        </a>
      </li>
    {/each}
  </ul>
{/snippet}

<!-- FAB Button - only visible on mobile, respects safe area insets -->
<div
  class="fixed z-50 md:hidden"
  style="right: calc(1.5rem + env(safe-area-inset-right, 0px)); bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px));"
>
  <Drawer.Root bind:open direction="bottom">
    <Drawer.Trigger>
      {#snippet child({ props })}
        <Button
          {...props}
          variant="secondary"
          class="h-14 w-14 rounded-full border border-border/50 shadow-lg"
          aria-label="Open navigation menu"
        >
          <Menu class="!size-5" />
        </Button>
      {/snippet}
    </Drawer.Trigger>
    <Drawer.Content>
      <Drawer.Header class="flex flex-row items-center justify-between border-b">
        <Drawer.Title>{$LL.nav.title()}</Drawer.Title>
        <Drawer.Close>
          {#snippet child({ props })}
            <Button {...props} variant="ghost" size="icon" class="h-8 w-8">
              <X class="size-4" />
              <span class="sr-only">Close</span>
            </Button>
          {/snippet}
        </Drawer.Close>
      </Drawer.Header>

      <!-- Scrollable navigation links -->
      <nav class="flex-1 overflow-y-auto p-4">
        <div class="flex flex-col gap-2">
          <!-- Main navigation -->
          {@render navigationMenu(mainNavItems)}

          <!-- Settings section -->
          <div class="mt-2">
            <div
              class="flex items-center gap-2 px-3 py-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
            >
              <Settings class="size-4" />
              <span>{$LL.nav.settings()}</span>
            </div>
            {@render navigationMenu(settingsNavItems)}
          </div>

          <!-- Admin sections (only visible if has admin access) -->
          {#if hasAdminAccess(user.adminRole)}
            {#each adminNavSections as section (section.title)}
              <div class="mt-2">
                <div
                  class="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                >
                  <span>{section.title}</span>
                  <Badge
                    variant={user.adminRole === "admin" ? "default" : "secondary"}
                    class="px-1.5 py-0 text-[10px] leading-4 tracking-normal normal-case"
                  >
                    {adminRoleLabel}
                  </Badge>
                </div>
                {@render navigationMenu(section.items, section.title)}
              </div>
            {/each}
          {/if}
        </div>
      </nav>

      <!-- Pinned footer: language toggle and sign out (always visible) -->
      <div
        class="flex items-center justify-between border-t p-4"
        style="padding-bottom: calc(1rem + env(safe-area-inset-bottom, 0px));"
      >
        <div class="flex items-center gap-2">
          <Languages class="size-5 text-muted-foreground" />
          <LanguageToggle itemClass="h-8 px-3" />
        </div>
        <form class="contents" {...signOut}>
          <button
            type="submit"
            onclick={handleNavClick}
            class="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10"
          >
            <LogOut class="size-5" />
            <span>{$LL.nav.signOut()}</span>
          </button>
        </form>
      </div>
    </Drawer.Content>
  </Drawer.Root>
</div>
