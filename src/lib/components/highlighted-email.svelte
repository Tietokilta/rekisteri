<script lang="ts">
  const {
    email,
    sharedAddresses = [],
    sharedLocalParts = [],
  }: {
    email: string;
    sharedAddresses?: string[];
    sharedLocalParts?: string[];
  } = $props();

  const markClass = "bg-transparent font-medium text-amber-600 dark:text-amber-400";

  const normalized = $derived(email.trim().toLowerCase());
  const atIndex = $derived(email.indexOf("@"));
  const localPart = $derived(atIndex === -1 ? email : email.slice(0, atIndex));
  const domainPart = $derived(atIndex === -1 ? "" : email.slice(atIndex));

  const fullMatch = $derived(sharedAddresses.includes(normalized));
  const localMatch = $derived(!fullMatch && sharedLocalParts.includes(localPart.trim().toLowerCase()));
</script>

{#if fullMatch}
  <mark class={markClass} data-highlight="shared-address">{email}</mark>
{:else if localMatch}
  <mark class={markClass} data-highlight="same-local-part">{localPart}</mark>{domainPart}
{:else}
  {email}
{/if}
