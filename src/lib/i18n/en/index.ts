import type { Translation } from "../i18n-types";

const en = {
  // Application
  app: {
    title: "Membership Registry",
  },

  // Navigation
  nav: {
    title: "Navigation",
    dashboard: "Member card",
    membership: "Membership history",
    buyMembership: "Buy membership",
    settings: "Settings",
    profile: "Profile",
    account: "Account & sign-in",
    admin: {
      title: "Admin",
      membership: "Membership",
      identityAccess: "Identity & access",
      groups: "Groups",
      organization: "Organization",
      applications: "Applications",
      members: "Members",
      memberships: "Memberships",
      meetings: "Meetings",
      membershipTypes: "Membership types",
      users: "Users",
      verifyQr: "Verify QR",
      settings: "Settings",
    },
    signOut: "Sign out",
  },

  // Dashboard
  dashboard: {
    welcome: "Welcome, {name}!",
    membershipStatus: "Membership status",
    noMembership: "No active membership",
    getFirstMembership: "Get your first membership",
    viewAll: "View all",
    purchaseNew: "Purchase new",
    renewMembership: "Renew membership",
    completePayment: "Complete payment",
    profileIncomplete: "Complete your profile",
    profileIncompleteDescription: "We need your name and home municipality to register your membership.",
    completeProfile: "Go to profile",
    paymentSuccess: "Payment successful!",
    paymentSuccessDescription: "Your membership will be updated shortly.",
    onboarding: {
      title: "Apply for membership",
      done: "Done",
      detailsTitle: "Your details",
      detailsDescription: "Name and home municipality",
      detailsAction: "Fill in your details",
      detailsEdit: "Edit",
      membershipTitle: "Choose a membership type",
      membershipDescription: "If you study at Aalto, also verify your aalto.fi email address.",
      membershipAction: "Choose membership",
      paymentTitle: "Pay the membership fee",
      decisionTitle: "Board approval",
      decisionDescription: "You'll get an email once your membership is approved.",
    },
  },

  // Member Card
  memberCard: {
    title: "Member card",
    show: "Show member card",
    close: "Close",
    qrAlt: "Member verification QR code",
    qrError: "Failed to generate QR code",
    retry: "Retry",
  },

  // Settings
  settings: {
    myGroups: "My groups",
    noGroups: "You don’t belong to any groups.",
    correctGroups: "Missing a group or see a mistake? Contact",
    title: "Settings",
    description: "Manage your profile and preferences",
    profile: {
      title: "Profile",
      description: "Personal information and preferences",
      emailManagement: "Emails are managed on the <>Account & sign-in<> page.",
    },
    account: {
      title: "Account & sign-in",
      description: "Email addresses, passkeys and other devices.",
      descriptionWithApps: "Email addresses, passkeys, other devices and connected apps.",
    },
    passkeys: {
      title: "Passkeys",
      description: "Sign in with your device's screen lock instead of an email code.",
    },
    emails: {
      title: "Email addresses",
      description: "Manage secondary emails",
    },
    applications: {
      title: "Connected apps",
      description: "Apps you've signed in to with the Membership Registry.",
      noGrants: "You haven't connected any apps.",
      revoke: "Revoke access",
      revokedSuccess: "Access revoked successfully",
      grantedOn: "Granted on",
      scopes: "Granted permissions",
    },
  },

  // Authentication
  auth: {
    signIn: "Sign in",
    signInOrCreateAccount: "Sign in or create account",
    signInDescription: "Enter your email to sign in or create a new account.",
    continue: "Continue",
    signOut: "Sign out",
    email: "Email",
    code: "Code",
    verify: "Verify",
    codeSentTo: "We sent an 8-character code to {email}.",
    resendCode: "Resend code",
    changeEmail: "Change email address",
    noEmailFound: "No email found",
    incorrectCode: "Incorrect code.",
    codeExpired: "The code has expired. Send a new code.",
    codeExpiredResent: "The verification code was expired. We sent another code to your inbox.",
    codeSent: "A new code was sent to your inbox.",
    emailNotFound: "Email not found",

    // Passkey
    passkey: {
      signInWithPasskey: "Sign in with passkey",
      sendEmailCode: "Send email code",
      newUserHint: "New here? Choose email code to create your account.",
      signingInAs: "Signing in as:",
      useDifferentEmail: "Use a different email",
      or: "or",
      authenticating: "Authenticating...",
      authFailed: "Authentication failed. Please try again or use email code.",
      authCancelled: "Authentication was cancelled",
      rateLimited: "Too many attempts. Please try again later or use email code.",
      regFailed: "Failed to register passkey. Please try again later.",
      regCancelled: "Registration was cancelled",
      regAlreadyRegistered:
        "This device is already registered. If you want to re-register, please delete the old passkey first.",
      lastUsed: "last used",

      // Server errors
      tooManyAttempts: "Too many authentication attempts. Please try again later.",
      failedGenerateAuthOptions: "Failed to generate authentication options",
      noAuthChallenge: "No authentication challenge found. Please start authentication again.",
      failedVerifyAuth: "Failed to verify authentication",
      failedGenerateRegOptions: "Failed to generate registration options",
      noRegChallenge: "No registration challenge found. Please start registration again.",
      failedVerifyReg: "Failed to verify passkey registration",
      failedList: "Failed to list passkeys",
      notFound: "Passkey not found or does not belong to user",

      // Banner
      bannerTitle: "Add a passkey",
      bannerSetup: "Set up now",
      settingUp: "Setting up...",
      dismiss: "Dismiss",

      // Management page
      title: "Passkeys",
      manageDescription: "Manage your passkeys for faster sign-in",
      addPasskey: "Add passkey",
      adding: "Adding...",
      noPasskeys: "No passkeys.",
      createdAt: "Created",
      lastUsedAt: "Last used",
      never: "Never",
      synced: "Synced",
      transports: "Transports",
      deleteTitle: "Delete this passkey?",
      deleteDescription: "You won't be able to sign in with {name} anymore.",
      deletePasskey: "Delete passkey",
      rename: "Rename",
      deviceName: "Device name",
      save: "Save",
      saving: "Saving...",
      cancel: "Cancel",
      continue: "Continue",
      nameOptional: "Optional - leave empty to use date",
      nameThisPasskey: "Name this passkey?",
    },
  },

  // Emails
  emails: {
    accountMergedOwner: {
      subject: "{organizationName}: an email address was added to your account",
      body: `{movedEmail} was added to your account ({accountEmail}) and can now be used to sign in.
Time: {when}

If this was you, you don't need to do anything.

If you didn't do this, remove the address from your account:
{emailsUrl}

Removing it also signs out other devices. On the same page, check for any passkeys you don't recognize.

Need help? Contact the board: {contactEmail}

{organizationName}`,
    },
    accountMergedMoved: {
      subject: "{organizationName}: your email address was moved to another account",
      body: `Your email address {movedEmail} was moved to the account {accountEmail} and now signs you in there. Your previous empty account was deleted.
Time: {when}

If this was you, you don't need to do anything.

If you didn't do this, sign in and remove your address from the account:
{emailsUrl}

Or contact the board: {contactEmail}

{organizationName}`,
    },
    otp: {
      subject: "{organizationName} Membership Registry sign-in code",
      body: `Your login code is: {code}

This code will expire in 10 minutes.

@{domain} #{code} {organizationName}`,
    },
    paymentSuccess: {
      subject: "Payment received - Awaiting board approval",
      body: `Thank you for your {membershipName} membership payment ({amount})!

Your payment has been received and your membership application is awaiting approval at the next board meeting.

You will receive an email once your membership is approved.

Best regards,
{organizationName}`,
    },
    membershipApproved: {
      subject: "Welcome to {organizationName}!",
      body: `Hi {firstName}!

Your membership application has been approved. Welcome as a member of {organizationName}!

Membership details:
- Type: {membershipName}
- Valid: {startDate} - {endDate}

You can now participate in guild activities and enjoy member benefits.

See you at events!

Best regards,
{organizationName}`,
    },
    membershipRenewed: {
      subject: "Your membership has been renewed!",
      body: `Hi {firstName}!

Your membership has been automatically renewed after payment.

Membership details:
- Type: {membershipName}
- Valid: {startDate} - {endDate}

Thank you for continuing as a member!

Best regards,
{organizationName}`,
    },
  },

  // User
  user: {
    welcome: "Welcome {firstNames} {lastName}!",
    hi: "Hi, {email}!",
    editInfo: "Edit your information",
    email: "Email",
    firstNames: "First names",
    preferredName: "Preferred name (optional)",
    preferredNameDescription: "The first name you go by. If left empty, we use your first names.",
    lastName: "Last name",
    homeMunicipality: "Municipality of residence",
    preferredLanguage: "Preferred language (optional)",
    preferredLanguageDescription:
      "Language you prefer to receive communications in (e.g. membership emails or weekly newsletters)",
    preferredLanguageOptions: {
      unspecified: "Unspecified",
      finnish: "Finnish",
      english: "English",
    },
    allowEmails: "Other emails",
    allowEmailsDescription: "Receive emails about things not related to membership (e.g. weekly newsletters)",
    saveSuccess: "Information saved successfully",
    saveError: "Failed to save information",
  },

  // Secondary Emails
  emailVerification: {
    title: "Verify your {domain} email",
    reverifyTitle: "Verify your {domain} email again",
    expired: "Your email verification expired on {date}.",
    emailLabel: "{domain} email",
    emailPlaceholder: "firstname.lastname@{domain}",
    wrongDomain: "Enter your {domain} email.",
    sendCode: "Send code",
    enterCode: "Enter the code",
    codeSent: "We sent an 8-character code to {email}.",
    code: "Code",
    verify: "Verify",
    changeEmail: "Change email",
    resendCode: "Send a new code",
    codeResent: "We sent a new code.",
    verified: "{email} verified.",
    validUntil: "Verification valid until {date}.",
    conflict: {
      title: "This email address belongs to another account",
      merge:
        "You can merge your current account into the account for {email}. {current} will be added as a sign-in address, so you can sign in with either address.",
      mergeButton: "Merge accounts",
      separate:
        "You can switch to the account for {email}. Your current account ({current}) stays separate, and the accounts won't be merged.",
      signIn: "Switch to that account",
      changed: "Your account changed in the meantime. Check the text above and confirm again.",
      contactBoard: "The board can merge the accounts on request: <>{email}<>.",
    },
    switched: {
      title: "Signed in to the account for {email}",
      moved:
        "Your accounts were merged. {email} is now a sign-in address for this account, so you can sign in with either address.",
      kept: "Your previous account is unchanged. Sign in with {email} to use it.",
      dismiss: "Dismiss",
    },
    personalEmail: {
      title: "Add a personal email too",
      description: "Your {domain} address stops working after you graduate.",
      add: "Add email",
      later: "Later",
    },
  },

  signOutOtherDevices: {
    title: "Other devices",
    description: "Sign out of the Membership Registry on other devices and browsers.",
    descriptionWithApps:
      "Sign out of the Membership Registry on other devices and browsers. Connected apps keep access until you revoke it below.",
    count: "Signed in on {count} other {{device|devices}}.",
    none: "This is your only signed-in device.",
    button: "Sign out of other devices",
    confirmTitle: "Sign out of other devices?",
    confirmDescription: "This device stays signed in.",
    confirmButton: "Sign out",
    done: "Signed out of other devices.",
  },

  secondaryEmail: {
    // Page titles
    title: "Emails",
    manageDescription: "For signing in and verifying student status.",

    // Primary email
    primary: "Primary",
    primaryDescription: "This is your primary email address",

    // Add email
    addEmail: "Add email",
    adding: "Adding...",
    emailAddress: "Email address",
    emailPlaceholder: "teemu.teekkari@aalto.fi",
    addAndVerify: "Add and verify email",

    // Verification
    verifyTitle: "Verify your email",
    verifyDescription: "We sent an 8-character code to {email}",
    code: "Verification code",
    verify: "Verify",
    resendCode: "Resend code",
    changeEmail: "Change email",

    // Status
    status: {
      verified: "Verified",
      unverified: "Unverified",
      expired: "Expired",
    },

    // Details
    verifiedAt: "Verified",
    expiresAt: "Expires",
    neverExpires: "Never expires",
    domain: "Domain",

    // Actions
    delete: "Delete email",
    deleteTitle: "Delete this email address?",
    deleteDescription: "{email} will be removed from your account.",
    deleteVerifiedDescription: "{email} will be removed from your account, and you'll be signed out of other devices.",
    reverify: "Re-verify",
    verifyNow: "Verify now",
    makePrimary: "Make primary",
    makePrimaryTitle: "Change primary email address?",
    makePrimaryDescription:
      "{email} becomes your primary email address, and your current one moves to your other addresses.",

    // Messages
    addSuccess: "Verification code sent to {email}",
    verifySuccess: "Email verified successfully!",
    verifySuccessExpires: "Email verified! Expires on {date}",
    deleteSuccess: "Email deleted successfully",
    makePrimarySuccess: "Primary email changed successfully",

    // Errors
    invalidEmail: "Invalid email address",
    emailExists: "This email is already registered",
    limitReached: "Maximum 10 secondary emails allowed",
    verificationFailed: "Invalid verification code",
    rateLimited: "Too many requests. Please try again later",
    alreadyPrimary: "This is already your primary email.",
    emailNotFound: "Email not found",
    couldNotChangePrimary: "Could not change primary email. Email must be verified and not expired.",
    tooManyAttempts: "Too many attempts. Please try again later.",

    // Empty state
    noEmails: "No secondary emails",
    noEmailsDescription: "Add a secondary email for signing in or verifying membership",

    // Info
    infoExpiring: "Aalto.fi emails expire after 6 months and need re-verification",
    infoGeneral: "Secondary emails can be used for signing in and verifying membership",
  },

  // Membership
  membership: {
    title: "Membership history",
    historyDescription: "View and manage your memberships",
    current: "Current memberships",
    createNew: "Create a new membership",
    buy: "Buy membership",
    select: "Select membership type",
    priceUnavailable: "Price unavailable",
    type: "Type",
    continuityNote: "Memberships continue automatically if they are of the same type",
    startTime: "Start time",
    endTime: "End time",
    priceCents: "Price cents",
    price: "Price {price}€",
    add: "Add membership",
    noMembership: "No membership periods yet.",
    requiresStudentVerification: "Requires student verification",
    isStudent: "I am a student in Aalto University",
    studentDeclaration: "By buying this membership, you confirm that you study at Aalto University.",
    verifyStudentEmailToBuy: "Verify your {domain} email to buy this membership.",
    description: "Motivation for applying for membership",
    descriptionPlaceholder: "Describe why you are applying for membership...",
    descriptionRequired: "Motivation for applying for membership is required",
    getStarted: "Purchase a membership to get started",
    currentMemberships: "Active memberships",
    pastMemberships: "Past memberships",
    moreInfoInBylaws: "More information about memberships in the guild bylaws",
    alreadyHaveMembershipForPeriod: "You already have a membership for this period",
    noAvailableMemberships:
      "No memberships are currently available for purchase. You may already have a membership for every available period, or the next period may not be open yet.",
    willAutoApprove: "Will be automatically approved after payment",
    willRequireApproval: "Will require board approval after payment",
    autoApprovalAdminNote:
      "Members who had an approved membership of the same type in the immediately preceding period will be automatically approved upon renewal. For student memberships, a valid aalto.fi email is also required.",
    studentVerificationRequired: "Student verification required. Please add and verify your Aalto email address.",
    paymentSessionFailed:
      "Couldn't start the payment. Try again in a moment. If it keeps happening, contact the board.",

    // Status (aligned with bylaws / säännöt)
    status: {
      active: "Valid membership",
      activePaymentDue: "Active — new membership fee unpaid",
      resigned: "Resigned",
      renewed: "Renewed",
      changed: "Changed",
      rejected: "Rejected",
      awaitingPayment: "Awaiting payment",
      awaitingApproval: "Awaiting approval",
      unknown: "Unknown status",
    },
  },

  // Admin
  admin: {
    title: "Admin panel",
    readonlyBanner: "You have read-only access. You cannot modify data.",

    memberships: {
      title: "Membership periods",
      setupTypes: "Set up membership types",
      description: "Configure price and period",
      editMembership: "Edit membership",
      stripePriceId: "Stripe price ID",
      stripePriceIdDescription: "Price ID found on Stripe dashboard",
      stripePriceIdLabel: "Price ID {stripePriceId}",
      fetchingStripeMetadata: "Fetching Stripe data...",
      stripeMetadataPreview: "Stripe information:",
      productName: "Product name",
      priceNickname: "Price nickname",
      amount: "Amount",
      priceInactive: "Warning: This price is inactive in Stripe",
      legacyMembership: "Legacy membership (no Stripe price)",
      failedToLoadPrice: "Failed to load price",
    },

    membershipTypes: {
      title: "Membership types",
      description: "Create and edit membership types",
      createNew: "Create new type",
      createDescription: "Create a new membership type that can be used for memberships",
      editType: "Edit membership type",
      noTypes: "No membership types yet.",
      id: "ID",
      idDescription: "Unique identifier (used internally). Use lowercase letters, numbers, and hyphens.",
      idCannotChange: "ID cannot be changed after creation",
      nameFi: "Name (Finnish)",
      nameEn: "Name (English)",
      descriptionFi: "Description (Finnish, optional)",
      descriptionEn: "Description (English, optional)",
      descriptionPlaceholder: "Optional description for the membership type...",
      purchasable: "Purchasable",
      purchasableDescription: "Membership type is visible on the purchase page",
      notPurchasable: "Not purchasable",
      cannotDeleteInUse: "Cannot delete membership type that has memberships",
      idAlreadyExists: "A membership type with this ID already exists",
      membershipTypeNotFound: "Membership type not found",
    },

    settings: {
      title: "Settings",
      description: "Manage application settings, branding, organization details, and policies.",
      success: "Settings updated successfully",
      error: "Failed to update settings",
      tabs: {
        branding: "Branding & appearance",
        organization: "Organization",
        resignation: "Resignation & rules",
        privacyPolicy: "Privacy policy",
      },
      brandingDefaults: {
        title: "General branding",
        accentColor: "Accent color",
        accentColorDescription:
          "Optional. Leave disabled to use the default theme colors. If enabled, the same color is used in light and dark mode, so choose a color that works in both.",
        useAccentColor: "Use custom accent color",
        defaultAccentColor: "Using default light and dark theme colors.",
        appNameFi: "App name (FI)",
        appNameEn: "App name (EN)",
      },
      organizationDetails: {
        title: "Organization details",
        nameFi: "Organization name (FI)",
        nameEn: "Organization name (EN)",
        legalNameFi: "Legal organization name (FI)",
        legalNameEn: "Legal organization name (EN)",
        businessId: "Business ID (Y-tunnus)",
        overseerContact: "Registry overseer contact email",
        overseerAddress: "Registry overseer address",
      },
      resignation: {
        title: "Resignation & rules",
        rulesUrlFi: "Organization rules URL (FI)",
        rulesUrlEn: "Organization rules URL (EN)",
        rule: "Organizations rule on resignation (e.g. §67)",
        defaultReasonFi: "Default reason for the resignation (FI)",
        defaultReasonEn: "Default reason for the resignation (EN)",
      },
      privacyPolicy: {
        title: "Privacy policy",
        fi: "In Finnish",
        en: "In English",
      },
      images: {
        title: "Logo (SVG) & favicon (PNG)",
        logoLight: "Logo (light mode)",
        logoDark: "Logo (dark mode)",
        faviconLight: "Favicon (light mode)",
        faviconDark: "Favicon (dark mode)",
        current: "Current:",
      },
      save: "Save customizations",

      oidc: {
        title: "Applications",
        description: "Manage applications that use OpenID Connect to sign in with a member registry account.",
        newClient: "New application",
        emptyState: "No applications yet.",
        clientId: "Client ID",
        claims: "Claims",
        redirectUris: "Redirect URIs",
        endpoints: {
          button: "Endpoints",
          title: "OIDC endpoints",
          description: "Public OIDC endpoints for this identity provider.",
          discovery: "Discovery document",
          authorization: "Authorization endpoint",
          token: "Token endpoint",
          userinfo: "UserInfo endpoint",
          jwks: "Public keys (JWKS)",
          logout: "Logout endpoint",
          openLink: "Open link",
          copyLink: "Copy link",
        },
        form: {
          createTitle: "Create new application",
          editTitle: "Edit: {name}",
          applicationName: "Application name",
          applicationNamePlaceholder: "e.g. Guild Forum",
          redirectUrisPlaceholder: "e.g. https://example.com/oauth/callback",
          openidClaims: "OpenID claims",
          signInRules: "Who can sign in?",
          requireGroup: "Require at least one of the selected groups",
          groupHint: "Select at least one group. Archived groups grant no access.",
          changed: "The application settings changed. Reload the page before saving.",
          selectedGroups: "Sign-in requires one of",
          shareGroups:
            "Everyone asked for consent sees the selected group names. The app receives memberships only with consent.",
          membersOnly: "Members only",
          membersOnlyDescription: "Only users with an active membership can sign in to this application.",
        },
        secret: {
          newTitle: "New client secret generated",
          newDescription: "Please copy this secret now. It will not be shown again:",
          regenerate: "Regenerate secret",
          regenerateTitle: "Regenerate client secret?",
          regenerateWarning:
            "Regenerating the secret will invalidate the current client secret and immediately revoke all active tokens for this application. This action cannot be undone.",
        },
        delete: {
          title: "Delete application?",
          description:
            "Are you sure you want to delete this OIDC application? All registered redirect URIs, grants, and active tokens associated with this application will be permanently removed. This action cannot be undone.",
        },
        toast: {
          copiedToClipboard: "Copied to clipboard",
          createSuccess: "OIDC client created",
          updateSuccess: "OIDC client updated",
          deleteSuccess: "OIDC client deleted",
          newSecret: "New client secret generated!",
        },
        error: {
          clientNotFound: "Client application not found.",
          unauthorized: "Unauthorized",
          interactionNotFound: "Consent session not found or expired.",
          interactionExpired: "Consent session has expired.",
        },
      },
    },

    members: {
      title: "Member registry",
      description: "Manage individual members",
      listTitle: "Members",
      count: "{count} {{member|members}}",
      homeMunicipality: "Municipality of residence: {homeMunicipality}",
      membershipType: "Membership type: {membershipType}",
      userId: "User identifier",
      userIdentifier: "Identifier",

      // Table
      table: {
        search: "Search members...",
        copyAsText: "Copy as text",
        copied: "Copied!",
        export: "Export",
        exportCurrentView: "Export current view (CSV)",
        exportSelectedRows: "Export selected rows (CSV) ({count})",
        customExport: "Custom export...",
        googleGroupsSection: "Google Groups",
        stripEmailAliases: "Strip email aliases",
        googleGroupsLanguageHint: "Members with no language set go to the Finnish lists.",
        exportGoogleGroup: "Export {list} ({language})",
        googleGroupLanguage: {
          finnish: "Finnish",
          english: "English",
        },
        exported: "Exported!",
        exportDialog: {
          title: "Export members",
          filtersTitle: "Filter members",
          transformationsTitle: "Transformations",
          stripAliasesHelp: "Removes +aliases from email addresses in the CSV export only.",
          targetScope: "Rows to export",
          allFiltered: "All members ({count})",
          selectedOnly: "Only selected members ({count})",
          noMatchingMembers: "No members match the selected filters.",
          filterYear: "Year:",
          filterType: "Membership type:",
          filterStatus: "Status:",
          filterEmailAllowed: "Only members with email permission",
          columnsTitle: "Columns to export",
          selectAllColumns: "Select all",
          resetColumns: "Reset defaults",
          cancel: "Cancel",
          downloadCsv: "Download CSV",
          exportSummary: "Exporting {count} {{member|members}}",
          columns: {
            firstNames: "First names",
            lastName: "Last name / organization",
            email: "Email",
            secondaryEmails: "Secondary emails",
            membershipType: "Membership type",
            status: "Status",
            period: "Membership period",
            municipality: "Municipality",
            preferredLanguage: "Preferred language",
            emailAllowed: "Email permission",
            createdAt: "Created at",
            stripeId: "Stripe ID",
          },
        },
        filterYear: "Year:",
        filterType: "Type:",
        filterStatus: "Status:",
        filterEmailAllowed: "Emails:",
        emailAllowed: "Allowed",
        emailNotAllowed: "Not allowed",
        all: "All",
        active: "Active",
        resigned: "Resigned",
        rejected: "Rejected",
        awaitingApproval: "Awaiting approval",
        awaitingPayment: "Awaiting payment",
        notRenewed: "Not renewed",
        notRenewedHint:
          "Active members whose period has ended, with no later membership that is active or awaiting approval. Honorary members aren't shown.",
        checkFirst: "Check first",
        checkFirstHint:
          "This account has a merge suggestion where only one account holds this period's membership. The member may have paid on the other account.",

        // Column headers
        name: "Name",
        email: "Email",
        membershipType: "Membership type",
        status: "Status",

        // Row details
        membershipsCount: "{count} {{membership|memberships}}",
        userDetails: "User details",
        userIdLabel: "User ID:",
        emailLabel: "Email:",
        secondaryEmailsLabel: "Secondary emails:",
        municipalityLabel: "Municipality:",
        preferredLanguageLabel: "Preferred language:",
        emailAllowedLabel: "Email allowed:",
        yes: "Yes",
        no: "No",

        // Membership details
        memberships: "Memberships",
        membershipsOf: "{filtered} of {total} memberships",
        typeLabel: "Type:",
        periodLabel: "Period:",
        priceLabel: "Price:",
        statusLabel: "Status:",
        createdLabel: "Created:",
        stripeSessionLabel: "Stripe session:",
        descriptionLabel: "Motivation:",
        descriptionFallback: "No motivation provided",

        // Actions
        approve: "Approve",
        reject: "Reject",
        reactivate: "Reactivate",
        changeMembershipType: "Correct membership type",
        deemResigned: "Deem resigned",
        resignMembership: "Resign",

        // Pagination
        showing: "Showing {start}–{end} of {total} members",
        previous: "Previous",
        next: "Next",

        // Bulk actions
        selectAll: "Select all",
        selectRow: "Select row",
        selectedCount: "{count} selected",
        bulkApprove: "Approve ({count})",
        bulkDeemResigned: "Deem resigned ({count})",
        clearSelection: "Clear selection",

        // Confirmation dialogs — bulk
        confirmApproveTitle: "Approve {count} members",
        confirmApproveDescription: "Are you sure you want to approve the following members?",
        confirmDeemResignedTitle: "Deem {count} members resigned",
        confirmDeemResignedDescription:
          "Are you sure you want to deem the following members resigned? The reason will be saved to the audit log.",
        deemResignedSkipsRenewed: "Skipping {count} selected {{member|members}} who renewed or owe no fee (honorary).",
        confirm: "Confirm",
        cancel: "Cancel",

        // Confirmation dialogs — individual
        confirmApproveSingleTitle: "Approve membership",
        confirmApproveSingleDescription: "Are you sure you want to approve {name}'s membership?",
        confirmDeemResignedSingleTitle: "Deem member resigned",
        confirmDeemResignedSingleDescription: "Are you sure you want to deem {name} resigned?",
        confirmResignSingleTitle: "Resign member",
        confirmResignSingleDescription: "Are you sure you want to record {name}'s resignation?",
        confirmRejectSingleTitle: "Reject membership",
        confirmRejectSingleDescription: "Are you sure you want to reject {name}'s application?",
        confirmReactivateSingleTitle: "Reactivate membership",
        confirmReactivateSingleDescription: "Are you sure you want to reactivate {name}'s membership?",
        changeMembershipTypeTitle: "Correct membership type",
        changeMembershipTypeDescription: "Select the correct membership type for {name}.",
        newMembershipType: "New membership type",
        changeMembershipTypeNote:
          "Only equal-priced types from the same period can be selected. Stripe's original purchase data will not be changed.",
        noCompatibleMembershipType: "No equal-priced membership type is available for this period.",
        membershipTypeChanged: "Membership type corrected",
        reasonLabel: "Reason (saved to audit log)",
        deemResignedDefaultReason: "Deemed resigned (bylaws §8 p2) — membership fee unpaid",
      },

      // Add member
      addMember: "Add member",
      memberType: "Member type",
      person: "Person",
      association: "Association",
      organizationName: "Organization name",
      organizationDetails: "Organization details",
      selectMembership: "Select membership",
      initialStatus: "Initial status",
      initialStatusDescription: "Awaiting approval requires board approval before membership is active",
      memberCreated: "Member added successfully",

      // Server errors
      memberNotFound: "Member not found",
      membershipNotFound: "Membership not found",
      duplicateMembership: "User already has a membership for this period",
      cannotChangeMembershipTypeFromStatus: "Only awaiting approval or active memberships can be corrected",
      membershipTypeChangePeriodMismatch: "The membership types must belong to the same period",
      membershipTypeUnchanged: "Select a different membership type",
      membershipTypeChangeRequiresStripePrice: "Both membership types must have a Stripe price",
      membershipTypeChangePriceMismatch: "The membership types must have the same price and currency",
      membershipTypeChangePriceCheckFailed: "Could not verify the membership prices from Stripe",
      membershipTypeChangeConflict: "The membership changed while you were editing it. Please try again.",
      notAwaitingApproval: "Cannot approve member from this status",
      cannotReject: "Cannot reject member from this status",
      cannotDeemResigned: "Cannot deem member resigned from this status",
      cannotResign: "Cannot record resignation from this status",
      cannotReactivate: "Only resigned or rejected memberships can be reactivated",
      noMembersAwaitingApproval: "No members are awaiting approval",
      noMembersCanBeResigned: "No members can be deemed resigned",
      noMembersCanBeReactivated: "No members can be reactivated",
    },

    import: {
      title: "Import members",
      description: "Import members from CSV file",
      step1: "1. Upload CSV file",
      step2: "2. Review & resolve",
      step3: "3. Import",
      csvFile: "CSV file",
      expectedColumns: "Expected columns:",
      optional: "optional",
      existingMemberships: "Existing memberships in database:",
      matchNote: "CSV rows are matched by type + start date. Missing memberships can be created below.",
      availableTypeIds: "Available membership type IDs:",
      start: "Start:",
      end: "End:",
      validationErrors: "Validation errors:",
      success: "Import successful!",
      successCount: "Imported {successCount} of {totalRows} {{member|members}}",
      viewErrors: "View {errorCount} {{error|errors}}",
      failed: "Import failed",
      preview: "Import preview",
      uniqueUsers: "Unique users (created or updated):",
      recordsToCreate: "Member records to create:",
      willBeActive: "Will be marked as active:",
      willBeResigned: "Will be marked as resigned:",
      note: "Note: Existing users will have their info updated. Overlapping member records (same user + membership) will be skipped.",
      dataPreview: "CSV data preview",
      firstNames: "First names",
      lastName: "Last name",
      municipality: "Municipality",
      email: "Email",
      membershipType: "Membership type",
      startDate: "Start date",
      showingRows: "Showing first 10 of {rowCount} rows",
      noRows: "No valid rows to import",
      uploadPrompt: "Upload a CSV file to preview",
      importing: "Importing...",
      importButton: "Import {count} {{member|members}}",
      // Analysis categories
      matched: "Matched",
      matchedDesc: "{count} {{row|rows}} matched to existing memberships",
      unmatched: "Needs resolution",
      unmatchedDesc: "{count} {{row|rows}} need membership resolution",
      errors: "Errors",
      errorsDesc: "{count} {{row|rows}} have validation errors",
      // Unmatched resolution
      unmatchedMemberships: "Missing memberships",
      unmatchedMembershipsDesc: "The following membership type + start date combinations don't exist in the database:",
      quickCreate: "Quick create",
      quickCreateDesc: "Create as legacy membership (ends {endDate})",
      linkToExisting: "Link to existing",
      selectMembership: "Select membership...",
      createAllMissing: "Create all missing memberships",
      creating: "Creating...",
      created: "Created!",
      linked: "Linked",
      createFailed: "Failed to create membership",
      rowsAffected: "{count} {{row|rows}} affected",
      resolveToImport: "Resolve all unmatched rows to enable import",
      invalidDataFormat: "Invalid data format",
      csvColumnsMismatch: "CSV columns don't match expected: {columns}",
      csvMissingColumns: "Missing required columns: {columns}",
      csvUnknownColumns: "Unknown columns: {columns}",
      invalidTypeIdsError: "Invalid membership type IDs: {invalidTypes}. Available IDs: {availableIds}",
      rowError: "Row {row}: {message}",
      rowErrorDetail: "Row {row} ({email}): {error}",
      or: "or",
      statusHeader: "Status",
      pending: "Pending",
    },

    groups: {
      intro: "Groups organize existing accounts without changing registry roles.",
      newGroup: "New group",
      editGroup: "Edit group",
      slug: "Slug",
      slugHint:
        "The slug is permanent. Use lowercase letters (a–z) and digits, separated by a single dot, hyphen or underscore.",
      taken: "This slug is already in use.",
      name: "Display name",
      description: "Description",
      empty: "No groups yet.",
      archived: "Archived",
      archivedHint: "Archived. This group grants no access.",
      archive: "Archive",
      restore: "Restore",
      signInApps: "This group is listed in the sign-in rules for {apps}.",
      archiveHint: "Archiving suspends access granted through this group.",
      restoreHint: "Restoring reactivates access granted through this group.",
      members: "Group members",
      noMembers: "No one is in this group yet.",
      remove: "Remove",
      removeFrom: "Remove from {group}?",
      add: "Add users",
      search: "Search by name or email",
      selected: "{count} selected",
      paste: "Paste email addresses separated by commas, semicolons or line breaks",
      preview: "Preview members",
      matches: "Users to add",
      duplicates: "Duplicates skipped",
      unmatched: "Unmatched addresses",
      apply: "Add to group ({count})",
      tooMany: "You can add up to {limit} users at a time. Split this selection into smaller batches.",
      stale: "Could not save this selection. Check the group and preview the users again.",
    },
    users: {
      title: "Manage users",
      description: "Manage user accounts and administrators",
      adminsSection: "Administrators",
      usersSection: "Users",

      table: {
        search: "Search users...",
        id: "ID",
        email: "Email",
        name: "Name",
        role: "Role",
        lastActive: "Last active",
        actions: "Actions",
        never: "Never",
        promote: "Promote to admin",
        demote: "Remove admin",
        merge: "Merge users",
        noUsers: "No users",
        noResults: "No search results",
        showing: "Showing {start}–{end} of {total} users",
        roleAdmin: "Admin",
        roleReadonly: "Read-only",
        roleNone: "User",
      },

      // Server errors
      userNotFound: "User not found",
      cannotDemoteLastAdmin: "Cannot demote the last admin",
      cannotChangeOwnRole: "You cannot change your own role",
      cannotMergeSelf: "Cannot merge a user with themselves",
      primaryUserNotFound: "Primary user not found",
      secondaryUserNotFound: "Secondary user not found",
      primaryEmailMismatch: "Primary email confirmation does not match",
      secondaryEmailMismatch: "Secondary email confirmation does not match",
      cannotMergeOverlapping:
        'Cannot merge: Both users have membership "{type}" for the same period ({startDate} - {endDate})',
      cannotMergeGroupAssignments: "These accounts cannot be merged because at least one has a group assignment.",
      cannotMergeBothUsedApps:
        "Cannot merge: both accounts have signed in to apps (primary: {primaryApps}; secondary: {secondaryApps}). Apps know each account separately, so merging would disconnect one of them.",

      merge: {
        title: "Merge users",
        description:
          "Merge two user accounts into one. All data from the secondary user will be transferred to the primary user.",
        selectSecondary: "Select user to merge",
        selectSecondaryPlaceholder: "Search users by email or name...",
        step1Title: "Step 1: Select user to merge",
        step2Title: "Step 2: Review data to merge",
        step3Title: "Step 3: Confirm merge",
        primaryUser: "Primary user (keeps their email)",
        secondaryUser: "Secondary user (merged into the primary)",
        willBeMerged: "The following will be transferred to the primary user:",
        memberships: "All memberships",
        secondaryEmails: "All secondary emails",
        passkeys: "All passkeys",
        meetingAttendance: "Meeting attendance",
        sharedMeetingsTitle: "Both accounts attended the same meeting",
        sharedMeetingsDescription:
          "Their attendance will be combined into one attendee for: {meetings}. This usually means one person was checked in twice, so check the attendance after merging.",
        appsTitle: "Apps signed in to",
        appsNone: "none",
        appsKeepSecondary:
          "Only the secondary account has signed in to apps, so its account record is kept for the apps to recognise. It gets the primary email address and the primary account is merged into it.",
        primaryEmailWillBecome: "Secondary user's email will become a secondary email",
        confirmByTyping: "Confirm by typing both email addresses:",
        irreversibleWarning:
          "This action cannot be undone. The two accounts become one account that keeps the primary email address, and the secondary email becomes a secondary email address. Both accounts are signed out here on every device; apps they are already signed in to stay signed in.",
        typePrimaryEmail: "Type primary user's email",
        typeSecondaryEmail: "Type secondary user's email",
        cancel: "Cancel",
        next: "Next",
        previous: "Previous",
        mergeUsers: "Merge users",
        merging: "Merging...",
        success: "Users merged successfully!",
        overlappingMembershipsError: "Merge failed: both users have memberships for the same period",
        noOverlappingMemberships: "No overlapping memberships - merge is safe",
        checkingMemberships: "Checking memberships...",
      },
      yearStrip: {
        caption: "Memberships by academic year",
        merged: "After merging",
        empty: "Neither account has any memberships.",
        blocksMerge: "Blocks the merge",
        conflictTitle: "These accounts can't be merged yet",
        conflictDescription:
          "Both hold the same membership as active or pending: {memberships}. Mark one as resigned or rejected in the member registry, then try again.",
      },
      suggestions: {
        title: "Suggested merges",
        description:
          "Accounts that probably belong to the same person. Pairs where only one account has this period's membership come first.",
        count: "{count} {{pair|pairs}}",
        blocksRenewal: "Paid on one account only",
        blocksRenewalHint:
          "Only one account has this period's membership, so the other one looks like it hasn't renewed.",
        weak: "Weak match",
        weakHint: "Only the part before @ matches, which addresses like info@ share by chance.",
        sameName: "Same name",
        sharedAddress: "Shared address: {address}",
        sameLocalPart: "Same email prefix: {localPart}@",
        commonName: "Common name: {count} accounts",
        pastOverlap: "Same membership on both",
        pastOverlapHint:
          "Both accounts have the same membership active or pending, so they're likely two different people.",
        showYears: "Membership years",
        review: "Review merge",
        dismiss: "Different people",
        dismissed: "Suggestion dismissed",
        dismissFailed: "Couldn't dismiss the suggestion",
        showMore: "Show {count} more",
        loading: "Looking for accounts of the same person…",
        loadFailed: "Couldn't load suggestions",
        likelyMatches: "Likely matches",
        badge: "{count} suggested {{merge|merges}}",
      },
    },

    verifyQr: {
      title: "Verify member QR",
      description: "Scan member QR codes to verify membership status",
      startScanning: "Start scanning",
      stopScanning: "Stop scanning",
      scanInstructions: "Point camera at member's QR code",
      cameraError: "Could not access camera. Please check permissions.",
      invalidQr: "Invalid QR code. This code is not recognized.",
      verifyError: "Failed to verify QR code. Please try again.",
      userInfo: "Member information",
      memberships: "Memberships",
      noMemberships: "No memberships found",
      scanNext: "Scan next",
      closeScanner: "Close scanner",
    },
    meetings: {
      title: "Meetings",
      description: "Track who is present at a guild meeting.",
      runningMeetings: "In progress",
      upcomingMeetings: "Upcoming meetings",
      noUpcomingMeetings: "No upcoming meetings.",
      pastMeetings: "Past meetings",
      meetingTitle: "Meeting title",
      create: "Create meeting",
      scheduledStart: "Scheduled start",
      actualStart: "Actual start",
      scheduledFor: "Scheduled for {time}",
      started: "Started {time}",
      notStarted: "Not started yet",
      statusRunning: "In progress",
      closed: "Closed",
      closedAt: "Closed {time}. Reasoned corrections remain available.",
      meetingTimes: "Meeting times",
      createdAt: "Created {time}",
      editTimes: "Edit times",
      saveTimes: "Save times",
      startNow: "Start meeting",
      recess: "Recess",
      shortRecess: "Short recess",
      longRecess: "Long recess",
      startRecess: "Start recess",
      shortRecessHint: "Check out only those who leave",
      longRecessHint: "Check everyone out now; check returning people back in",
      endRecess: "Resume meeting",
      recessMode: "Mode",
      recessStart: "Recess start",
      recessEnd: "Recess end",
      recessCancelled: "Cancelled",
      saveRecess: "Save recess",
      ongoing: "ongoing",
      recessSince: "{mode} since {time}",
      recessEntriesPending: "Entries recorded during the recess take effect when the meeting resumes.",
      recessGuidance:
        "During a short recess, check out only those who leave. A long recess checks everyone out at its start; check returning people back in.",
      editRecess: "Edit recess",
      cancelRecess: "Cancel recess",
      restoreRecess: "Restore recess",
      recessCorrectionHistory: "Recess correction history",
      longRecessConfirmTitle: "Start a long recess?",
      longRecessConfirmDescription:
        "Everyone present is checked out at the recess start. Check returning people back in when the meeting resumes.",
      pendingReentry: "Entered during recess",
      pendingStart: "Entered before meeting start",
      attendanceEffectiveAt: "counts from {time}",
      noAttendanceEffect: "no effect on attendance",
      presentNow: "Present: {members} members, {guests} guests",
      attendedTotal: "Attended: {members} members, {guests} guests",
      timePresent: "Time present",
      firstArrival: "Arrived",
      lastDeparture: "Left",
      untilEnd: "Until the end",
      inRoom: "In the room now: {count}",
      export: "Export",
      downloadEvents: "Event log CSV",
      close: "Close meeting",
      reopen: "Reopen meeting",
      closeConfirmTitle: "Close the meeting?",
      closeConfirmDescription:
        "No new entries or exits can be recorded after closing. Reasoned corrections remain possible, and the meeting can be reopened.",
      search: "Search name or email",
      loadingRegistry: "Loading the registry…",
      retry: "Try again",
      registryLoadFailed: "Could not load the registry. Only guests can be added.",
      searchHint:
        "Enter checks the selected person in or out; arrow keys change the selection. Ctrl+Z undoes the latest action.",
      scanQr: "Scan QR",
      scanningIn: "Scanning in",
      scanningOut: "Scanning out",
      switchToScanOut: "Switch to scanning out",
      switchToScanIn: "Switch to scanning in",
      suggestScanOut: "Checking people out? Switch to scanning out below.",
      suggestScanIn: "Checking people in? Switch to scanning in below.",
      scanIn: "In",
      scanOut: "Out",
      scanRecording: "Recording attendance...",
      scanFailed: "Could not record the scan. Check the attendee list before retrying.",
      scanAlreadyIn: "Already checked in",
      scanAlreadyOut: "Already checked out",
      scanClosed: "The meeting is closed",
      scanQueued: "Can't reach the server. The scan is queued and will be sent automatically.",
      scansQueued: "{count} queued",
      queuedScanFailed: "A queued scan was not recorded: {reason}",
      addGuestNamed: 'Add "{name}" as a guest and check in',
      guest: "Guest",
      checkIn: "Check in",
      checkOut: "Check out",
      checkedIn: "{name} checked in",
      checkedOut: "{name} checked out",
      undo: "Undo",
      attendees: "Attendees",
      noAttendees: "No one has been checked in yet.",
      filterAll: "All",
      filterPresent: "Present",
      filterAway: "Away",
      filterGuests: "Guests",
      person: "Person",
      membership: "Membership",
      status: "Status",
      lastAction: "Last action",
      noMembership: "No active membership",
      present: "Present",
      away: "Away",
      addMissedAction: "Add missed action",
      correction: "Add a reasoned correction",
      correctAction: "Correct action",
      effectiveTime: "Effective time",
      correctionReason: "Reason for correction",
      editAttendee: "Edit person",
      moreActions: "More actions",
      editAttendeeDescription:
        "Fix the name or link to a member. Applies to all of this person's entries in this meeting.",
      attendeeNameOrMember: "Guest name or member search",
      attendeeMergeHint: "{name} is already in this meeting. Their entries will be combined into one person.",
      attendeeUpdated: "Person updated",
      direction: "Direction",
      entered: "Entered",
      left: "Left",
      saveCorrection: "Save correction",
      undoAction: "Undo action",
      redoAction: "Restore action",
      voidedAction: "Undone",
      corrected: "Corrected",
      originalAction: "Original action",
      correctionHistory: "Correction history",
      undoLast: "Undo latest",
      redoLast: "Restore latest undone",
      undoDone: "Action undone",
      restoreDone: "Action restored",
      history: "Event log",
      sourceManual: "manual",
      sourceScan: "scan",
      sourceCorrection: "correction",
      meetingStartedLog: "Meeting started",
      meetingClosedLog: "Meeting closed",
      recessStartedLog: "{mode} started",
      recessEndedLog: "Recess ended, meeting resumed",
      actionWarnings: "Attendance actions have {count} conflicts. Review them before using the counts for decisions.",
      duplicateIn: "Entry while this person was already present",
      outWithoutIn: "Exit while this person was absent",
    },
  },

  // OIDC
  oidc: {
    consent: {
      title: "OIDC authorization",
      introduction: "This app is asking to read your information.",
      signInPrompt: "Please sign in to proceed.",
      signInAction: "Go to sign in",
      switchAccount: "Switch account",
      accountId: "Your account ID",
      groupSharing: "The app can see which of these groups you belong to now and in the future.",
      groupsNow: "Shared now",
      groupsRestored: "Shared if the group is restored",
      groupsLater: "Shared if you join",
      noGroupsNow: "You don’t belong to any of these groups.",
      noGroupsSelected: "No groups will be shared.",
      requestedPermissions: "What the app will see",
      groupRequired: "You don’t belong to a group required for sign-in.",
      allowAccess: "Allow access",
      deny: "Deny",
      membersOnly: "This application is only for members with an active membership.",
      getMembership: "Get a membership",
      reauthRequired: "This application asks you to sign in again before continuing.",
      signInAgain: "Sign in again",
    },
    error: {
      title: "Authentication error",
      genericDescription:
        "An error occurred during authentication. Application administrators can investigate this issue using the error identifier code.",
      errorCode: "Error identifier code",
    },
  }, // Common
  common: {
    save: "Save",
    delete: "Delete",
    deleteFailed: "Failed to delete",
    edit: "Edit",
    cancel: "Cancel",
    actions: "Actions",
    create: "Create",
    select: "Select",
    loading: "Loading...",
    optional: "optional",
    onePerLine: "(one per line)",
    copyUri: "Copy URI",
    required: "Required",
    fieldRequired: "This field is required",
    close: "Close",
    done: "Done",
  },

  // Error page
  error: {
    title: "Oops! Something went wrong",
    notFound: "Page not found",
    notFoundDescription: "The page you're looking for doesn't exist or has been moved.",
    serverError: "Server error",
    genericError: "An error occurred",
    errorCode: "Error code: {code}",
    backToHome: "Back to home",
    tryAgain: "Try again",

    // Form/API validation errors
    notAuthenticated: "Not authenticated",
    tooManyRequests: "Too many requests",
    tooManyRequestsNetwork:
      "Too many requests. This could be due to network activity or multiple attempts. Try again later or from a different network.",
    unauthorized: "Unauthorized",
    resourceNotFound: "Not found",
    updateFailed: "Failed to update information",
  },

  // Documents & Legal
  documents: {
    footer: {
      privacyPolicy: "Privacy statement",
    },
  },
} satisfies Translation;

export default en;
