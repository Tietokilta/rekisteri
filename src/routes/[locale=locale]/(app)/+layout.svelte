<script lang="ts">
  import type { LayoutServerData } from "./$types";
  import { SidebarProvider, SidebarInset } from "#lib/components/ui/sidebar/index.js";
  import AppSidebar from "#lib/components/app-sidebar.svelte";
  import MobileNav from "#lib/components/mobile-nav.svelte";
  import Footer from "#lib/components/footer.svelte";
  import AccountSwitchNotice from "#lib/components/account-switch-notice.svelte";

  let { children, data }: { children: import("svelte").Snippet; data: LayoutServerData } = $props();
</script>

<SidebarProvider>
  <AppSidebar user={data.user} />
  <SidebarInset class="min-w-0">
    <div class="flex min-h-svh flex-col">
      <div class="flex-1">
        {#if data.accountSwitch}
          <div class="container mx-auto max-w-2xl px-4 pt-8">
            <AccountSwitchNotice notice={data.accountSwitch} />
          </div>
        {/if}
        {@render children()}
      </div>
      <!-- Leave room below the footer for the mobile menu button -->
      <Footer class="pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:pb-0" />
    </div>
  </SidebarInset>
</SidebarProvider>
<!-- FAB placed outside SidebarProvider to avoid stacking context issues -->
<MobileNav user={data.user} />
