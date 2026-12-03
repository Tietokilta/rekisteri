import { describe, it, expect } from "vitest";
import * as v from "valibot";
import { createOidcClientSchema } from "../../src/routes/[locale=locale]/(app)/admin/settings/schema";

function parseRedirectUris(redirectUris: string) {
  return v.safeParse(createOidcClientSchema, { name: "App", redirectUris });
}

describe("OIDC client redirect URIs", () => {
  it.for([
    { input: "https://app.example.com/callback", uris: ["https://app.example.com/callback"] },
    { input: "http://localhost:3000/callback", uris: ["http://localhost:3000/callback"] },
    { input: "http://127.0.0.1/cb", uris: ["http://127.0.0.1/cb"] },
    { input: "http://[::1]:8080/cb", uris: ["http://[::1]:8080/cb"] },
    {
      input: "  https://a.example/cb \n\n https://b.example/cb\n",
      uris: ["https://a.example/cb", "https://b.example/cb"],
    },
  ])("accepts $input", ({ input, uris }) => {
    const result = parseRedirectUris(input);
    expect(result.success).toBe(true);
    expect(result.output).toMatchObject({ redirectUris: uris });
  });

  it.for([
    { reason: "plain http on another host", input: "http://app.example.com/callback" },
    { reason: "a fragment", input: "https://app.example.com/callback#done" },
    { reason: "a javascript: URL", input: "javascript:alert(1)" },
    { reason: "a relative path", input: "/callback" },
    { reason: "one bad line among good ones", input: "https://app.example.com/callback\njavascript:alert(1)" },
  ])("rejects $reason", ({ input }) => {
    const result = parseRedirectUris(input);
    expect(result.success).toBe(false);
    expect(result.issues?.[0]?.message).toMatch(/Redirect URIs must be absolute https URLs/);
  });

  it.for(["", " \n \n"])("requires at least one URI (%j)", (input) => {
    const result = parseRedirectUris(input);
    expect(result.issues?.[0]?.message).toBe("At least one redirect URI is required");
  });
});
