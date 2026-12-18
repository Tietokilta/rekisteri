/** The parts of an oidc-provider interaction the login page decides on. */
export type LoginInteraction = {
  iat: number;
  params: Record<string, unknown>;
  prompt: { name: string; reasons: string[] };
};

// Grant only what this request asked for, limited to the scopes the client is allowed
export function grantedScopes(requested: unknown, clientScopes: string[]): string[] {
  const allowed = new Set(["openid", ...clientScopes]);
  const requestedScopes = typeof requested === "string" ? requested.split(" ") : [];
  return requestedScopes.filter((scope) => allowed.has(scope));
}

// Login prompt reasons this page can resolve by signing the right user in. The others (essential acr
// values) can't be satisfied here and would loop back, so they end the flow.
const RESOLVABLE_REASONS = new Set([
  "no_session",
  "login_prompt",
  "max_age",
  "id_token_hint",
  "rekisteri_session",
  "active_membership", // Interactions opened before the client_access check was deployed.
  "client_access",
]);

// The subject of the (already validated) id_token_hint
function hintedSubject(interaction: LoginInteraction): string | undefined {
  const hint = interaction.params.id_token_hint;
  if (typeof hint !== "string") return undefined;
  try {
    return JSON.parse(Buffer.from(hint.split(".", 2)[1] ?? "", "base64url").toString("utf8")).sub;
  } catch {
    return undefined;
  }
}

export function unresolvableReason(interaction: LoginInteraction) {
  return interaction.prompt.name === "login"
    ? interaction.prompt.reasons.find((r) => !RESOLVABLE_REASONS.has(r))
    : undefined;
}

/**
 * The signed-in user, if their session can complete this interaction. prompt=login needs a sign-in
 * made during this interaction; max_age one made during it or within max_age seconds; id_token_hint
 * the hinted user. Otherwise the page asks the user to sign in again.
 */
export function sessionUser<U extends { id: string }>(
  locals: { user: U | null; session: { createdAt: Date } | null },
  interaction: LoginInteraction,
  now = Date.now(),
) {
  if (!locals.user || !locals.session) return null;
  const reasons = interaction.prompt.reasons;
  const signedInAt = locals.session.createdAt.getTime();
  // iat has whole seconds, so a session from that same second could predate the interaction
  const signedInDuringInteraction = signedInAt >= (interaction.iat + 1) * 1000;
  if (reasons.includes("login_prompt") && !signedInDuringInteraction) return null;
  const maxAge = Number(interaction.params.max_age);
  const tooOld = Number.isFinite(maxAge) && signedInAt < now - maxAge * 1000;
  if (reasons.includes("max_age") && tooOld && !signedInDuringInteraction) return null;
  if (reasons.includes("id_token_hint") && hintedSubject(interaction) !== locals.user.id) return null;
  return { user: locals.user, authTime: Math.floor(locals.session.createdAt.getTime() / 1000) };
}
