import { describe, expect, it } from "vitest";
import { remoteErrorMessage } from "#lib/utils.js";

describe("remoteErrorMessage", () => {
  it.for([
    { name: "Error instance", cause: new Error("Boom"), expected: "Boom" },
    {
      name: "empty Error falls back",
      cause: Object.assign(new Error("ignored"), { message: "" }),
      expected: "Fallback",
    },
    {
      name: "SvelteKit HttpError body.message",
      cause: { status: 400, body: { message: "Yksikään jäsen ei odota hyväksyntää" } },
      expected: "Yksikään jäsen ei odota hyväksyntää",
    },
    { name: "empty body.message falls back", cause: { status: 400, body: { message: "" } }, expected: "Fallback" },
    { name: "plain message object", cause: { message: "Plain failure" }, expected: "Plain failure" },
    { name: "unknown object falls back", cause: { status: 500 }, expected: "Fallback" },
    { name: "null falls back", cause: null, expected: "Fallback" },
  ])("$name", ({ cause, expected }) => {
    expect(remoteErrorMessage(cause, "Fallback")).toBe(expected);
  });
});
