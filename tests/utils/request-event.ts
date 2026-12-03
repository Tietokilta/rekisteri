import type { Cookies, RequestEvent } from "@sveltejs/kit";

/** Map-backed cookies, enough for server code that reads and writes cookies on an event. */
export function cookieJar(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const cookies = {
    get: (name: string) => values.get(name),
    getAll: () => [...values].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void values.set(name, value),
    delete: (name: string) => void values.delete(name),
  } as unknown as Cookies;
  return { values, cookies };
}

/**
 * A RequestEvent for calling server functions directly in tests: cookies, locals,
 * the client address and request headers. Pass `cookies` to share a jar between calls,
 * like a browser does.
 */
export function fakeRequestEvent(
  options: {
    locals?: Partial<App.Locals>;
    cookies?: ReturnType<typeof cookieJar>;
    url?: string;
  } = {},
) {
  const jar = options.cookies ?? cookieJar();
  const url = new URL(options.url ?? "http://localhost/fi");
  const event = {
    cookies: jar.cookies,
    locals: { user: null, session: null, locale: "fi", ...options.locals },
    url,
    request: new Request(url, { headers: { "user-agent": "vitest" } }),
    getClientAddress: () => "127.0.0.1",
  } as unknown as RequestEvent;
  return { event, jar };
}
