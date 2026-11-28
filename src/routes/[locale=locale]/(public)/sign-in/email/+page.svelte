<script lang="ts">
  import { tick } from "svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import * as InputOTP from "#lib/components/ui/input-otp/index.js";
  import { REGEXP_ONLY_DIGITS_AND_CHARS } from "bits-ui";
  import type { PageData } from "./$types";
  import { verifyCode, resendEmail, changeEmail } from "./data.remote";
  import { verifyCodeSchema } from "./schema";

  let { data }: { data: PageData } = $props();

  let verifyFormEl: HTMLFormElement;

  async function handleComplete() {
    await tick();
    verifyFormEl.requestSubmit();
  }
</script>

<div class="my-8 flex flex-1 flex-col items-center gap-4 p-4">
  <h1 class="font-mono text-lg">{$LL.auth.signIn()}</h1>
  <p class="max-w-xs">{$LL.auth.codeSentTo({ email: data.email })}</p>
  <div class="flex w-full max-w-xs flex-col gap-4">
    <form bind:this={verifyFormEl} {...verifyCode.preflight(verifyCodeSchema)} class="contents">
      <div>
        <Label for="code">{$LL.auth.code()}</Label>
        <InputOTP.Root
          id="code"
          maxlength={8}
          pattern={REGEXP_ONLY_DIGITS_AND_CHARS}
          inputmode="text"
          name={verifyCode.fields.code.as("text").name}
          required
          class="capitalize"
          onComplete={handleComplete}
        >
          {#snippet children({ cells })}
            <InputOTP.Group class="w-full">
              {#each cells as cell, i (i)}
                <InputOTP.Slot {cell} class="w-auto min-w-0 flex-1" />
              {/each}
            </InputOTP.Group>
          {/snippet}
        </InputOTP.Root>
      </div>
      {#each verifyCode.fields.allIssues() as issue, i (i)}
        <p class="text-sm text-destructive" data-testid="otp-error">{issue.message}</p>
      {/each}
      <Button type="submit" disabled={!!verifyCode.pending}>{$LL.auth.verify()}</Button>
    </form>
    <form {...resendEmail} class="contents">
      <Button type="submit" variant="outline" disabled={!!resendEmail.pending}>{$LL.auth.resendCode()}</Button>
      {#if resendEmail.result?.message}
        <p>{resendEmail.result.message}</p>
      {/if}
    </form>
    <form {...changeEmail} class="contents">
      <Button type="submit" variant="outline" disabled={!!changeEmail.pending}>{$LL.auth.changeEmail()}</Button>
    </form>
  </div>
</div>
