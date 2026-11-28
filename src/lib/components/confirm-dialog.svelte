<script lang="ts">
  import type { Snippet } from "svelte";
  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.js";
  import { LL } from "#lib/i18n/i18n-svelte.js";

  interface Props {
    open: boolean;
    title: string;
    description: string;
    // The confirm button, usually a submit button inside the form it confirms
    action: Snippet;
  }

  let { open = $bindable(), title, description, action }: Props = $props();
</script>

<AlertDialog.Root bind:open>
  <AlertDialog.Content class="sm:max-w-md">
    <AlertDialog.Header>
      <AlertDialog.Title>{title}</AlertDialog.Title>
      <AlertDialog.Description>{description}</AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>{$LL.common.cancel()}</AlertDialog.Cancel>
      {@render action()}
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
