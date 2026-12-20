# Integrating with Rekisteri OIDC

Rekisteri provides OpenID Connect (OIDC Core 1.0 / OAuth 2.0) authentication for client applications using the authorization code flow with PKCE. Claims are available both in the signed `id_token` and from the UserInfo endpoint.

The issuer is the site origin, e.g. `https://rekisteri.tietokilta.fi`, so most client libraries only need the issuer URL and use discovery for the rest.

---

## 1. Endpoints

| Endpoint          | Method | Path                                | Description                                 |
| :---------------- | :----- | :---------------------------------- | :------------------------------------------ |
| **Discovery**     | `GET`  | `/.well-known/openid-configuration` | OpenID configuration document               |
| **JWKS**          | `GET`  | `/oidc/jwks`                        | Public RSA keys for JWT verification        |
| **Authorization** | `GET`  | `/oidc/authorize`                   | Login & consent flow                        |
| **Token**         | `POST` | `/oidc/token`                       | Authorization code & refresh token exchange |
| **UserInfo**      | `GET`  | `/oidc/userinfo`                    | Claims for the access token's scopes        |
| **Logout**        | `GET`  | `/oidc/logout`                      | RP-Initiated logout                         |

---

## 2. Authentication Flow

### Step 1: Authorization Request (`GET /oidc/authorize`)

Redirect the user to the authorization endpoint:

```
GET /oidc/authorize?
  client_id=YOUR_CLIENT_ID
  &redirect_uri=https%3A%2F%2Fmyapp.org%2Fcallback
  &response_type=code
  &state=RANDOM_STATE_STRING
  &code_challenge=PKCE_CODE_CHALLENGE
  &code_challenge_method=S256
```

- `scope`: Always include `openid`. Add `profile`, `email`, `membership`, `groups`, or `offline_access` (for refresh tokens) as permitted for your client. `offline_access` also requires `prompt=consent` (OIDC Core §11), so the user is asked for consent on each such request; without it no refresh token is issued.
- `code_challenge`: Base64URL-encoded SHA-256 hash of your PKCE `code_verifier`. PKCE (`S256`) is required for every client. In Discourse, enable the `openid connect use pkce` setting.

### Step 2: Callback with Code

Upon user authentication and consent, Rekisteri redirects to your `redirect_uri`:

```
GET https://myapp.org/callback?code=AUTHORIZATION_CODE&state=RANDOM_STATE_STRING
```

### Step 3: Token Exchange (`POST /oidc/token`)

Exchange the authorization code for tokens via backend POST (`application/x-www-form-urlencoded` or Basic Auth):

```http
POST /oidc/token HTTP/1.1
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
&client_id=YOUR_CLIENT_ID
&client_secret=YOUR_CLIENT_SECRET
&code=AUTHORIZATION_CODE
&redirect_uri=https%3A%2F%2Fmyapp.org%2Fcallback
&code_verifier=PKCE_CODE_VERIFIER
```

**Response:**

```json
{
  "access_token": "Gc0XfR2...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "id_token": "eyJhbGciOiJSUzI1NiIs...",
  "refresh_token": "5lYu78qYmY7a4D6...",
  "scope": "openid profile email offline_access"
}
```

The `id_token` already contains the claims for the granted scopes. The `access_token` can be used to fetch the same claims from `GET /oidc/userinfo` (`Authorization: Bearer ...`). It's only valid for UserInfo.

### Step 4: Refresh Token Exchange (`POST /oidc/token`)

If `offline_access` was requested and granted:

```http
POST /oidc/token HTTP/1.1
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token
&client_id=YOUR_CLIENT_ID
&client_secret=YOUR_CLIENT_SECRET
&refresh_token=YOUR_REFRESH_TOKEN
```

---

## 3. Scopes & Claims Reference

Claims are returned in the `id_token` (RS256) and from UserInfo, based on the scopes granted to the client. Standard OIDC claim names are used where one exists.

| Scope            | Claims                                                                                                                        | Description                                                                                                    |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| `openid`         | `sub`, `iss`, `aud`, `iat`, `exp`                                                                                             | Subject identifier and protocol timestamps                                                                     |
| `profile`        | `given_name` (`string`)<br>`family_name` (`string`)<br>`locale` (`"fi"` \| `"en"`)<br>`aalto_email_verified` (`boolean`)      | Name, language, and whether the user has a verified aalto.fi address (not student status: staff have them too) |
| `email`          | `email` (`string`)<br>`email_verified` (`boolean`)<br>`verified_emails` (`string[]`)<br>`optional_emails_allowed` (`boolean`) | Primary email, all currently verified emails, and permission for optional emails                               |
| `membership`     | `active_memberships` (`string[]`)                                                                                             | Identifiers of the user's active membership types                                                              |
| `groups`         | `groups` (`string[]`)                                                                                                         | Current group slugs shared with this application, e.g. `["hallinto"]`                                          |
| `offline_access` | _(issues `refresh_token`)_                                                                                                    | Enables refresh token generation                                                                               |

### Sharing groups

Before rolling back to a version without group support, stop requesting the `groups` scope and remove it from client registrations.

Enable **Groups** in the application settings, select the groups the app may see, and request `scope=openid groups`. Each installation chooses its own groups. For Discourse, set the OpenID Connect groups claim to `groups` and map the returned slugs to custom groups.

Membership includes direct assignments and memberships inherited through included groups. Archiving any group suspends that path. Only the approved groups are disclosed, without the source of membership.

Consent covers the listed groups, including future membership changes. Adding a group, including one previously removed from sharing, requires fresh consent. Silent sign-in with `prompt=none` cannot complete until the user approves the new list. Existing tokens cannot reveal an unapproved group. The ID token and UserInfo contain a sorted list of permanent slugs for the user's active groups that both the admin and user allowed. An empty list means no matches. Without the scope the claim is omitted.

Use UserInfo or refresh for current assignments. Removing a member or archiving a group stops disclosure on subsequent requests. Restoring a group resumes sharing for previously approved members. Issued ID tokens retain their original claims. A group name does not confer registry privileges.

### Sign-in restrictions

In **Applications**, choose who can sign in. The default allows any signed-in account. **Members only** requires active guild membership. A group restriction requires at least one active assignment in the selected groups. Enabling both requires both conditions. These checks are independent of the `groups` scope and its disclosure list. For example, a CMS can limit sign-in to Hallinto without receiving any group names.

Rekisteri checks access at sign-in (including SSO), consent, code exchange, refresh and UserInfo. Losing the last qualifying group blocks access. Archiving the group leaves the restriction in place. Silent sign-in can return `interaction_required`, pending consent `access_denied`, code exchange or refresh `invalid_grant`, and UserInfo HTTP 401. Restoring access can make otherwise valid tokens usable again. Applications must enforce their own session lifetimes.

Enable group restrictions only after all serving instances support them. Older servers ignore the saved rule. Before rolling back, restrict access in the application.

---

## 4. Integration Example (NextAuth.js / Auth.js)

```javascript
import OIDCProvider from "next-auth/providers/oidc";

export const authOptions = {
  providers: [
    OIDCProvider({
      id: "rekisteri",
      name: "Rekisteri",
      issuer: "https://rekisteri.tietokilta.fi",
      clientId: REKISTERI_CLIENT_ID,
      clientSecret: REKISTERI_CLIENT_SECRET,
      authorization: { params: { scope: "openid profile email" } },
      checks: ["pkce", "state"],
      profile(profile) {
        return {
          id: profile.sub,
          name: `${profile.given_name} ${profile.family_name}`,
          email: profile.email,
        };
      },
    }),
  ],
};
```
