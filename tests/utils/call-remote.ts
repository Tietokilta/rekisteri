// @ts-expect-error -- SvelteKit ships no type declarations for its internal server module
import { with_request_store } from "@sveltejs/kit/internal/server";
import type { RemoteCommand } from "$app/server";
import type { User } from "../../src/lib/server/db/schema";

/**
 * Runs SvelteKit remote functions (`command`, `form`) in Vitest, as the request of a signed-in user,
 * so integration tests exercise the real handler: its auth guard, validation and DB writes.
 *
 * SvelteKit has no public API for calling remote functions outside a request, so this uses the
 * request store from `@sveltejs/kit/internal/server` and the form's `__.fn` internals. If a SvelteKit
 * upgrade breaks it, the failure shows here rather than as a passing test.
 */

const withRequestStore = with_request_store as <T>(store: unknown, fn: () => T) => T;

export type RemoteUser = Pick<User, "id" | "email" | "adminRole"> & Partial<User>;

function requestStore(user: RemoteUser | null) {
  const url = new URL("http://localhost/fi/admin");
  const event = {
    locals: {
      user,
      session: user ? { id: `session-${user.id}`, userId: user.id } : null,
      locale: "fi",
    },
    request: new Request(url, { method: "POST", headers: { "user-agent": "vitest" } }),
    url,
    params: {},
    route: { id: null },
    isRemoteRequest: true,
    isSubRequest: false,
    cookies: { get: () => {}, getAll: () => [], set: () => {}, delete: () => {}, serialize: () => "" },
    getClientAddress: () => "127.0.0.1",
    setHeaders: () => {},
    fetch,
    platform: undefined,
  };
  return { event, state: {} } as never;
}

/** Calls a `command` remote function as the given user and resolves to its result. */
export function runCommand<Input, Output>(
  fn: RemoteCommand<Input, Output>,
  input: Input,
  user: RemoteUser | null,
): Promise<Output> {
  return withRequestStore(requestStore(user), () => Promise.resolve(fn(input)));
}

type FormInternals = {
  __: { fn: (data: unknown, meta: object, formData: FormData) => Promise<FormOutput> };
};
type FormOutput = { result?: unknown; issues?: { message: string; name: string }[] };

/**
 * Submits a `form` remote function as the given user. Resolves to the form's output: `result` when
 * the handler returned, `issues` when it rejected the input with `invalid()`. HTTP errors reject.
 */
export function submitForm(form: object, data: unknown, user: RemoteUser | null): Promise<FormOutput> {
  const { __ } = form as unknown as FormInternals;
  return withRequestStore(requestStore(user), () => __.fn(data, {}, new FormData()));
}
