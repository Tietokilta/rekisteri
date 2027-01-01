import type { BaseTranslation } from "../i18n-types";

const fi = {
  // Application
  app: {
    title: "Jäsenrekisteri",
  },

  // Navigation
  nav: {
    title: "Navigaatio",
    dashboard: "Jäsenkortti",
    membership: "Jäsenhistoria",
    buyMembership: "Osta jäsenyys",
    settings: "Asetukset",
    profile: "Profiili",
    account: "Tili ja kirjautuminen",
    admin: {
      title: "Hallinta",
      membership: "Jäsenyys",
      identityAccess: "Identiteetti ja oikeudet",
      groups: "Ryhmät",
      organization: "Organisaatio",
      applications: "Sovellukset",
      members: "Jäsenrekisteri",
      memberships: "Jäsenyyskaudet",
      meetings: "Kokoukset",
      membershipTypes: "Jäsenyystyypit",
      users: "Käyttäjät",
      verifyQr: "Tarkista QR",
      settings: "Asetukset",
    },
    signOut: "Kirjaudu ulos",
  },

  // Dashboard
  dashboard: {
    welcome: "Tervetuloa, {name}!",
    membershipStatus: "Jäsenyystila",
    noMembership: "Ei aktiivista jäsenyyttä",
    getFirstMembership: "Hanki jäsenyys",
    viewAll: "Näytä kaikki",
    purchaseNew: "Osta uusi",
    renewMembership: "Uusi jäsenyys",
    completePayment: "Jatka maksua",
    profileIncomplete: "Täydennä profiilisi",
    profileIncompleteDescription: "Tarvitsemme nimesi ja kotikuntasi jäsenyyden rekisteröintiä varten.",
    completeProfile: "Siirry profiiliin",
    paymentSuccess: "Maksu onnistui!",
    paymentSuccessDescription: "Jäsenyytesi päivittyy hetken kuluttua.",
    onboarding: {
      title: "Hae jäsenyyttä",
      done: "Valmis",
      detailsTitle: "Omat tiedot",
      detailsDescription: "Nimi ja kotikunta",
      detailsAction: "Täytä tiedot",
      detailsEdit: "Muokkaa",
      membershipTitle: "Valitse jäsenyystyyppi",
      membershipDescription: "Jos opiskelet Aallossa, vahvista myös aalto.fi-sähköpostiosoitteesi.",
      membershipAction: "Valitse jäsenyys",
      paymentTitle: "Maksa jäsenmaksu",
      decisionTitle: "Hallituksen hyväksyntä",
      decisionDescription: "Saat sähköpostin, kun jäsenyytesi on hyväksytty.",
    },
  },

  // Member Card
  memberCard: {
    title: "Jäsenkortti",
    show: "Näytä jäsenkortti",
    close: "Sulje",
    qrAlt: "Jäsentodistuksen QR-koodi",
    qrError: "QR-koodin luominen epäonnistui",
    retry: "Yritä uudelleen",
  },

  // Settings
  settings: {
    myGroups: "Omat ryhmät",
    noGroups: "Et kuulu yhteenkään ryhmään.",
    correctGroups: "Puuttuuko ryhmä tai onko tiedoissa virhe? Ota yhteyttä:",
    title: "Asetukset",
    description: "Hallinnoi profiiliasi ja asetuksiasi",
    profile: {
      title: "Profiili",
      description: "Henkilötiedot ja asetukset",
      emailManagement: "Sähköposteja hallinnoidaan <>Tili ja kirjautuminen<> -sivulla.",
    },
    account: {
      title: "Tili ja kirjautuminen",
      description: "Sähköpostiosoitteet, avainkoodit ja muut laitteet.",
      descriptionWithApps: "Sähköpostiosoitteet, avainkoodit, muut laitteet ja liitetyt sovellukset.",
    },
    passkeys: {
      title: "Avainkoodit",
      description: "Kirjaudu laitteen näytön lukituksella ilman sähköpostikoodia.",
    },
    emails: {
      title: "Sähköpostiosoitteet",
      description: "Hallinnoi toissijaisia sähköposteja",
    },
    applications: {
      title: "Liitetyt sovellukset",
      description: "Sovellukset, joihin olet kirjautunut jäsenrekisterillä.",
      noGrants: "Et ole liittänyt sovelluksia.",
      revoke: "Peru pääsy",
      revokedSuccess: "Pääsy peruttu",
      grantedOn: "Myönnetty",
      scopes: "Myönnetyt oikeudet",
    },
  },

  // Authentication
  auth: {
    signIn: "Kirjaudu sisään",
    signInOrCreateAccount: "Kirjaudu sisään tai luo tili",
    signInDescription: "Syötä sähköpostisi kirjautuaksesi tai luodaksesi uuden tilin.",
    continue: "Jatka",
    signOut: "Kirjaudu ulos",
    email: "Sähköposti",
    code: "Koodi",
    verify: "Vahvista",
    codeSentTo: "Lähetimme 8-merkkisen koodin osoitteeseen {email}.",
    resendCode: "Lähetä uusi koodi",
    changeEmail: "Vaihda sähköpostiosoite",
    noEmailFound: "Sähköpostia ei löytynyt",
    incorrectCode: "Virheellinen koodi.",
    codeExpired: "Koodi on vanhentunut. Lähetä uusi koodi.",
    codeExpiredResent: "Vahvistuskoodi oli vanhentunut. Lähetimme uuden koodin sähköpostiisi.",
    codeSent: "Uusi koodi on lähetetty sähköpostiisi.",
    emailNotFound: "Sähköpostia ei löytynyt",

    // Passkey
    passkey: {
      signInWithPasskey: "Kirjaudu avainkoodilla",
      sendEmailCode: "Lähetä sähköpostikoodi",
      newUserHint: "Uusi käyttäjä? Valitse sähköpostikoodi luodaksesi tilin.",
      signingInAs: "Kirjaudutaan sisään:",
      useDifferentEmail: "Käytä toista sähköpostiosoitetta",
      or: "tai",
      authenticating: "Tunnistaudutaan...",
      authFailed: "Tunnistautuminen epäonnistui. Yritä uudelleen tai käytä sähköpostikoodia.",
      authCancelled: "Tunnistautuminen peruttiin",
      rateLimited: "Liian monta yritystä. Yritä myöhemmin uudelleen tai käytä sähköpostikoodia.",
      regFailed: "Avainkoodin rekisteröinti epäonnistui. Yritä myöhemmin uudelleen.",
      regCancelled: "Rekisteröinti peruttiin",
      regAlreadyRegistered:
        "Tämä laite on jo rekisteröity. Jos haluat rekisteröidä uudelleen, poista vanha avainkoodi ensin.",
      lastUsed: "viimeksi käytetty",

      // Server errors
      tooManyAttempts: "Liian monta tunnistautumisyritystä. Yritä myöhemmin uudelleen.",
      failedGenerateAuthOptions: "Tunnistautumisasetusten luominen epäonnistui",
      noAuthChallenge: "Tunnistautumishaastetta ei löytynyt. Aloita tunnistautuminen uudelleen.",
      failedVerifyAuth: "Tunnistautumisen varmennus epäonnistui",
      failedGenerateRegOptions: "Rekisteröintiasetusten luominen epäonnistui",
      noRegChallenge: "Rekisteröintihaastetta ei löytynyt. Aloita rekisteröinti uudelleen.",
      failedVerifyReg: "Avainkoodin rekisteröinnin varmennus epäonnistui",
      failedList: "Avainkoodien haku epäonnistui",
      notFound: "Avainkoodia ei löytynyt tai se ei kuulu käyttäjälle",

      // Banner
      bannerTitle: "Lisää avainkoodi",
      bannerSetup: "Ota käyttöön",
      settingUp: "Otetaan käyttöön...",
      dismiss: "Sulje",

      // Management page
      title: "Avainkoodit",
      manageDescription: "Hallinnoi avainkoodeja nopeampaa kirjautumista varten",
      addPasskey: "Lisää avainkoodi",
      adding: "Lisätään...",
      noPasskeys: "Ei avainkoodeja.",
      createdAt: "Luotu",
      lastUsedAt: "Viimeksi käytetty",
      never: "Ei koskaan",
      synced: "Synkronoitu",
      transports: "Kuljetustavat",
      deleteTitle: "Poistetaanko avainkoodi?",
      deleteDescription: "Et voi enää kirjautua avainkoodilla {name}.",
      deletePasskey: "Poista avainkoodi",
      rename: "Nimeä uudelleen",
      deviceName: "Laitteen nimi",
      save: "Tallenna",
      saving: "Tallennetaan...",
      cancel: "Peruuta",
      continue: "Jatka",
      nameOptional: "Valinnainen - jätä tyhjäksi käyttääksesi päivämäärää",
      nameThisPasskey: "Nimeä tämä avainkoodi?",
    },
  },

  // Emails
  emails: {
    accountMergedOwner: {
      subject: "{organizationName}: tilillesi lisättiin sähköpostiosoite",
      body: `Tilillesi {accountEmail} lisättiin sähköpostiosoite {movedEmail}, jolla voi nyt kirjautua tilillesi.
Aika: {when}

Jos teit tämän itse, sinun ei tarvitse tehdä mitään.

Jos et tehnyt tätä, poista osoite tililtäsi:
{emailsUrl}

Poistaminen kirjaa samalla muut laitteet ulos. Tarkista samalta sivulta myös, ettei tilillä ole tuntemattomia avainkoodeja.

Tarvitsetko apua? Ota yhteyttä hallitukseen: {contactEmail}

{organizationName}`,
    },
    accountMergedMoved: {
      subject: "{organizationName}: sähköpostiosoitteesi siirrettiin toiselle tilille",
      body: `Sähköpostiosoitteesi {movedEmail} siirrettiin tilille {accountEmail}, jolle kirjaudut nyt tällä osoitteella. Aiempi tyhjä tilisi poistettiin.
Aika: {when}

Jos teit tämän itse, sinun ei tarvitse tehdä mitään.

Jos et tehnyt tätä, kirjaudu sisään ja poista osoitteesi tililtä:
{emailsUrl}

Voit myös ottaa yhteyttä hallitukseen: {contactEmail}

{organizationName}`,
    },
    otp: {
      subject: "{organizationName:string}: jäsenrekisterin sisäänkirjautumiskoodi",
      body: `Kirjautumiskoodisi on: {code:string}

Koodi vanhenee 10 minuutin kuluttua.

@{domain:string} #{code:string} {organizationName:string}`,
    },
    paymentSuccess: {
      subject: "Maksu vastaanotettu - Odottaa hallituksen hyväksyntää",
      body: `Kiitos {membershipName:string}-jäsenyytesi maksusta ({amount:string})!

Maksusi on vastaanotettu ja jäsenhakemuksesi odottaa hallituksen hyväksyntää seuraavassa kokouksessa.

Saat sähköpostiviestin, kun jäsenyytesi on hyväksytty.

Terveisin,
{organizationName:string}`,
    },
    membershipApproved: {
      subject: "{organizationName:string}: jäsenhakemuksesi on hyväksytty",
      body: `Hei {firstName:string}!

{organizationName:string} on hyväksynyt jäsenhakemuksesi. Tervetuloa jäseneksi!

Jäsenyystiedot:
- Jäsenyystyyppi: {membershipName:string}
- Voimassa: {startDate:string} - {endDate:string}

Voit nyt osallistua organisaation toimintaan ja hyödyntää jäsenetuja.

Nähdään tapahtumissa!

Terveisin,
{organizationName:string}`,
    },
    membershipRenewed: {
      subject: "Jäsenyytesi on uusittu!",
      body: `Hei {firstName:string}!

Jäsenyytesi on uusittu automaattisesti maksun jälkeen.

Jäsenyystiedot:
- Jäsenyystyyppi: {membershipName:string}
- Voimassa: {startDate:string} - {endDate:string}

Kiitos, että jatkat jäsenenämme!

Terveisin,
{organizationName:string}`,
    },
  },

  // User
  user: {
    welcome: "Tervetuloa {firstNames} {lastName}!",
    hi: "Hei, {email}!",
    editInfo: "Muokkaa tietojasi",
    email: "Sähköposti",
    firstNames: "Etunimet",
    preferredName: "Kutsumanimi (valinnainen)",
    preferredNameDescription: "Etunimi, jolla sinua kutsutaan. Jos jätät tyhjäksi, käytämme etunimiäsi.",
    lastName: "Sukunimi",
    homeMunicipality: "Kotikunta",
    preferredLanguage: "Ensisijainen kieli (valinnainen)",
    preferredLanguageDescription:
      "Kieli, jolla haluat vastaanottaa viestintää (esim. jäsenyyssähköpostit tai viikkotiedote)",
    preferredLanguageOptions: {
      unspecified: "Ei määritelty",
      finnish: "Suomi",
      english: "Englanti",
    },
    allowEmails: "Muut sähköpostit",
    allowEmailsDescription: "Saan sähköposteja myös muista kuin jäsenyyteen liittyvistä asioista (esim. viikkotiedote)",
    saveSuccess: "Tiedot tallennettu onnistuneesti",
    saveError: "Tietojen tallentaminen epäonnistui",
  },

  // Secondary Emails
  emailVerification: {
    title: "Vahvista {domain}-sähköpostiosoitteesi",
    reverifyTitle: "Vahvista {domain}-sähköpostiosoitteesi uudelleen",
    expired: "Sähköpostiosoitteesi vahvistus vanheni {date}.",
    emailLabel: "{domain}-sähköpostiosoite",
    emailPlaceholder: "etunimi.sukunimi@{domain}",
    wrongDomain: "Syötä {domain}-sähköpostiosoitteesi.",
    sendCode: "Lähetä koodi",
    enterCode: "Syötä koodi",
    codeSent: "Lähetimme 8-merkkisen koodin osoitteeseen {email}.",
    code: "Koodi",
    verify: "Vahvista",
    changeEmail: "Vaihda osoite",
    resendCode: "Lähetä uusi koodi",
    codeResent: "Lähetimme uuden koodin.",
    verified: "{email} vahvistettu.",
    validUntil: "Vahvistus on voimassa {date} asti.",
    conflict: {
      title: "Tämä sähköpostiosoite kuuluu jo toiselle tilille",
      merge:
        "Voit yhdistää nykyisen tilisi osoitteen {email} tiliin. Osoite {current} lisätään tilin kirjautumisosoitteeksi, ja voit jatkossa kirjautua kummallakin osoitteella.",
      mergeButton: "Yhdistä tilit",
      separate:
        "Voit siirtyä osoitteen {email} tilille. Nykyinen tilisi ({current}) säilyy erillisenä, eikä tilejä yhdistetä.",
      signIn: "Siirry toiselle tilille",
      changed: "Tilisi tiedot muuttuivat sillä välin. Tarkista yllä oleva teksti ja vahvista uudelleen.",
      contactBoard: "Hallitus voi yhdistää tilit pyynnöstä: <>{email}<>.",
    },
    switched: {
      title: "Kirjauduit osoitteen {email} tilille",
      moved:
        "Tilit yhdistettiin. Osoite {email} on nyt tämän tilin kirjautumisosoite, joten voit kirjautua kummallakin osoitteella.",
      kept: "Aiempi tilisi säilyy ennallaan. Pääset siihen kirjautumalla osoitteella {email}.",
      dismiss: "Sulje",
    },
    personalEmail: {
      title: "Lisää myös henkilökohtainen sähköpostiosoite",
      description: "{domain}-sähköpostiosoite lakkaa toimimasta valmistumisen jälkeen.",
      add: "Lisää osoite",
      later: "Myöhemmin",
    },
  },

  signOutOtherDevices: {
    title: "Muut laitteet",
    description: "Kirjaudu ulos jäsenrekisteristä muilla laitteilla ja selaimilla.",
    descriptionWithApps:
      "Kirjaudu ulos jäsenrekisteristä muilla laitteilla ja selaimilla. Liitettyjen sovellusten pääsy pysyy voimassa, kunnes perut sen alla.",
    count: "Olet kirjautuneena {count} muulla laitteella.",
    none: "Olet kirjautuneena vain tällä laitteella.",
    button: "Kirjaudu ulos muilta laitteilta",
    confirmTitle: "Kirjaudutaanko ulos muilta laitteilta?",
    confirmDescription: "Tämä laite pysyy kirjautuneena.",
    confirmButton: "Kirjaudu ulos",
    done: "Kirjauduit ulos muilta laitteilta.",
  },

  secondaryEmail: {
    // Page titles
    title: "Sähköpostit",
    manageDescription: "Kirjautumista ja opiskelijavahvistusta varten.",

    // Primary email
    primary: "Ensisijainen",
    primaryDescription: "Tämä on ensisijainen sähköpostiosoitteesi",

    // Add email
    addEmail: "Lisää sähköposti",
    adding: "Lisätään...",
    emailAddress: "Sähköpostiosoite",
    emailPlaceholder: "teemu.teekkari@aalto.fi",
    addAndVerify: "Lisää ja vahvista sähköposti",

    // Verification
    verifyTitle: "Vahvista sähköpostisi",
    verifyDescription: "Lähetimme 8-merkkisen koodin osoitteeseen {email}",
    code: "Vahvistuskoodi",
    verify: "Vahvista",
    resendCode: "Lähetä uusi koodi",
    changeEmail: "Vaihda sähköpostiosoite",

    // Status
    status: {
      verified: "Vahvistettu",
      unverified: "Vahvistamaton",
      expired: "Vanhentunut",
    },

    // Details
    verifiedAt: "Vahvistettu",
    expiresAt: "Vanhenee",
    neverExpires: "Ei vanhene",
    domain: "Verkkotunnus",

    // Actions
    delete: "Poista sähköposti",
    deleteTitle: "Poistetaanko sähköpostiosoite?",
    deleteDescription: "{email} poistetaan tililtäsi.",
    deleteVerifiedDescription: "{email} poistetaan tililtäsi, ja samalla kirjaudut ulos muilta laitteilta.",
    reverify: "Vahvista uudelleen",
    verifyNow: "Vahvista nyt",
    makePrimary: "Vaihda ensisijaiseksi",
    makePrimaryTitle: "Vaihdetaanko ensisijainen sähköpostiosoite?",
    makePrimaryDescription:
      "{email} asetetaan ensisijaiseksi sähköpostiosoitteeksesi, ja nykyinen siirtyy muihin osoitteisiin.",

    // Messages
    addSuccess: "Vahvistuskoodi lähetetty osoitteeseen {email}",
    verifySuccess: "Sähköposti vahvistettu onnistuneesti!",
    verifySuccessExpires: "Sähköposti vahvistettu! Vanhenee {date}",
    deleteSuccess: "Sähköposti poistettu onnistuneesti",
    makePrimarySuccess: "Ensisijainen sähköposti vaihdettu onnistuneesti",

    // Errors
    invalidEmail: "Virheellinen sähköpostiosoite",
    emailExists: "Tämä sähköpostiosoite on jo rekisteröity",
    limitReached: "Enintään 10 toissijaista sähköpostia sallittu",
    verificationFailed: "Virheellinen vahvistuskoodi",
    rateLimited: "Liian monta pyyntöä. Yritä myöhemmin uudelleen",
    alreadyPrimary: "Tämä on jo ensisijainen sähköpostiosoitteesi.",
    emailNotFound: "Sähköpostia ei löytynyt",
    couldNotChangePrimary:
      "Ensisijaista sähköpostia ei voitu vaihtaa. Sähköpostin on oltava vahvistettu eikä se saa olla vanhentunut.",
    tooManyAttempts: "Liian monta yritystä. Yritä myöhemmin uudelleen.",

    // Empty state
    noEmails: "Ei toissijaisia sähköposteja",
    noEmailsDescription: "Lisää toissijainen sähköposti kirjautumista tai jäsenyyden vahvistamista varten",

    // Info
    infoExpiring: "Aalto.fi-sähköpostit vanhenevat 6 kuukauden kuluttua ja vaativat uudelleenvahvistuksen",
    infoGeneral: "Toissijaisia sähköposteja voidaan käyttää kirjautumiseen ja jäsenyyden vahvistamiseen",
  },

  join: {
    period: "Jäsenkausi {dates:string}",
    noCharge: "Kirjauduit sisään. Uutta maksua ei veloitettu.",
    pendingApproval: "Hakemuksesi odottaa hallituksen hyväksyntää",
    pendingPayment: "Hakemuksesi odottaa maksua",
    held: "Olet jo jäsen",
    title: "Liity jäseneksi",
    browse: "Tutustu jäsenyyksiin ja hintoihin",
    change: "Vaihda",
    signInEmail: "Voit kirjautua omalla sähköpostiosoitteellasi ja vahvistaa aalto.fi-osoitteesi myöhemmin.",
    existing: "Oletko jo jäsen?",
    renew: "Kirjaudu ja uusi jäsenyys",
    manage: "Oma jäsenyys",
    studentEmail: "Vahvista aalto.fi-osoitteesi hakemuksen yhteydessä.",
    approval: "Hallitus käsittelee uudet hakemukset maksun jälkeen. Saat tiedon hyväksymisestä sähköpostitse.",
    closed: "Jäsenyyksiä ei ole tällä hetkellä myynnissä.",
    retry: "Yritä hakea hinnat uudelleen",
  },

  // Membership
  membership: {
    title: "Jäsenhistoria",
    historyDescription: "Näytä ja hallitse jäsenyyksiäsi",
    current: "Nykyiset jäsenyydet",
    createNew: "Luo uusi jäsenyys",
    buy: "Osta jäsenyys",
    select: "Valitse jäsenyys",
    priceUnavailable: "Hinta ei saatavilla",
    type: "Tyyppi",
    continuityNote: "Jäsenyydet jatkuvat automaattisesti, jos ne ovat samaa tyyppiä",
    startTime: "Alkamisaika",
    endTime: "Päättymisaika",
    priceCents: "Hinta sentteinä",
    price: "Hinta {price}€",
    add: "Lisää jäsenyys",
    noMembership: "Ei vielä jäsenyyskausia.",
    requiresStudentVerification: "Edellyttää opiskelijastatusta",
    isStudent: "Olen opiskelija Aalto-yliopistossa",
    studentDeclaration: "Ostamalla tämän jäsenyyden vahvistat, että opiskelet Aalto-yliopistossa.",
    verifyStudentEmailToBuy: "Vahvista {domain}-sähköpostiosoitteesi ennen kuin ostat tämän jäsenyyden.",
    description: "Perustelut jäsenhakemukselle",
    descriptionPlaceholder: "Kerro, miksi haet jäsenyyttä...",
    descriptionRequired: "Perustelut jäsenhakemukselle vaaditaan",
    getStarted: "Osta jäsenyys päästäksesi alkuun",
    currentMemberships: "Aktiiviset jäsenyydet",
    pastMemberships: "Aiemmat jäsenyydet",
    moreInfoInBylaws: "Lisätietoja jäsenyyksistä killan säännöissä",
    alreadyHaveMembershipForPeriod: "Sinulla on jo jäsenyys tälle ajanjaksolle",
    noAvailableMemberships:
      "Jäsenyyksiä ei ole tällä hetkellä ostettavissa. Sinulla voi jo olla jäsenyys kaikille saatavilla oleville kausille, tai seuraavan kauden jäsenyyksiä ei ole vielä avattu.",
    willAutoApprove: "Hyväksytään automaattisesti maksun jälkeen",
    willRequireApproval: "Vaatii hallituksen hyväksynnän maksun jälkeen",
    autoApprovalAdminNote:
      "Jäsenet, joilla on hyväksytty jäsenyys samaa tyyppiä edellisellä kaudella, hyväksytään automaattisesti uusiessaan jäsenyytensä. Opiskelijajäsenyyksien automaattinen hyväksyntä edellyttää myös voimassa olevaa aalto.fi-sähköpostia.",
    studentVerificationRequired:
      "Opiskelijastatuksen vahvistus vaaditaan. Lisää ja vahvista Aalto-sähköpostiosoitteesi.",
    paymentSessionFailed:
      "Maksun aloittaminen epäonnistui. Yritä hetken päästä uudelleen. Jos ongelma jatkuu, ota yhteyttä hallitukseen.",

    // Status (aligned with bylaws / säännöt)
    status: {
      active: "Voimassa oleva jäsenyys",
      activePaymentDue: "Voimassa — uusi jäsenmaksu maksamatta",
      resigned: "Eronnut",
      renewed: "Uusittu",
      changed: "Vaihdettu",
      rejected: "Hylätty",
      awaitingPayment: "Odottaa maksua",
      awaitingApproval: "Odottaa hyväksyntää",
      unknown: "Tuntematon tila",
    },
  },

  // Admin
  admin: {
    title: "Hallintapaneeli",
    readonlyBanner: "Sinulla on vain lukuoikeus. Et voi muokata tietoja.",

    memberships: {
      title: "Jäsenyyskaudet",
      setupTypes: "Määritä jäsenyystyypit",
      description: "Muokkaa hintoja ja kausia",
      editMembership: "Muokkaa jäsenyyttä",
      stripePriceId: "Stripe hintakoodi",
      stripePriceIdDescription: "Stripe-hallintapaneelin tuotekoodi (Price ID)",
      stripePriceIdLabel: "Hintakoodi {stripePriceId}",
      fetchingStripeMetadata: "Haetaan Stripe-tietoja...",
      stripeMetadataPreview: "Stripe-tiedot:",
      productName: "Tuotteen nimi",
      priceNickname: "Hinnan nimi",
      amount: "Summa",
      priceInactive: "Varoitus: Tämä hinta ei ole aktiivinen Stripessä",
      legacyMembership: "Arkistojäsenyys (ei Stripe-hintaa)",
      failedToLoadPrice: "Hinnan lataus epäonnistui",
    },

    membershipTypes: {
      title: "Jäsenyystyypit",
      description: "Luo ja muokkaa jäsenyystyyppejä",
      createNew: "Luo uusi tyyppi",
      createDescription: "Luo uusi jäsenyystyyppi, jota voidaan käyttää jäsenyyksissä",
      editType: "Muokkaa jäsenyystyyppiä",
      noTypes: "Ei vielä jäsenyystyyppejä.",
      id: "Tunniste",
      idDescription: "Yksilöllinen tunniste (käytetään sisäisesti). Käytä pieniä kirjaimia, numeroita ja tavuviivoja.",
      idCannotChange: "Tunnistetta ei voi muuttaa luomisen jälkeen",
      nameFi: "Nimi (suomeksi)",
      nameEn: "Nimi (englanniksi)",
      descriptionFi: "Kuvaus (suomeksi, valinnainen)",
      descriptionEn: "Kuvaus (englanniksi, valinnainen)",
      descriptionPlaceholder: "Valinnainen kuvaus jäsenyystyypille...",
      purchasable: "Ostettavissa",
      purchasableDescription: "Jäsenyystyyppi näkyy käyttäjien ostosivulla",
      notPurchasable: "Ei ostettavissa",
      cannotDeleteInUse: "Jäsenyystyyppiä ei voi poistaa, koska sillä on jäsenyyksiä",
      idAlreadyExists: "Tämän tunnisteen omaava jäsenyystyyppi on jo olemassa",
      membershipTypeNotFound: "Jäsenyystyyppiä ei löytynyt",
    },

    settings: {
      title: "Asetukset",
      description: "Hallitse sovelluksen yleisiä asetuksia, teemoja, organisaation tietoja ja selosteita.",
      success: "Asetukset tallennettu onnistuneesti",
      error: "Asetusten tallentaminen epäonnistui",
      tabs: {
        branding: "Ulkoasu & teema",
        organization: "Organisaatio",
        resignation: "Erottaminen & säännöt",
        privacyPolicy: "Tietosuojaseloste",
      },
      brandingDefaults: {
        title: "Yleisilme",
        accentColor: "Korostusväri",
        accentColorDescription:
          "Valinnainen. Jätä pois käytöstä, jos haluat käyttää teeman oletusvärejä. Jos väri otetaan käyttöön, samaa väriä käytetään vaaleassa ja tummassa tilassa, joten valitse väri joka toimii molemmissa.",
        useAccentColor: "Käytä omaa korostusväriä",
        defaultAccentColor: "Käytössä ovat vaalean ja tumman teeman oletusvärit.",
        appNameFi: "Sovelluksen nimi (FI)",
        appNameEn: "Sovelluksen nimi (EN)",
      },
      organizationDetails: {
        title: "Organisaation tiedot",
        nameFi: "Organisaation nimi (FI)",
        nameEn: "Organisaation nimi (EN)",
        legalNameFi: "Organisaation virallinen nimi (FI)",
        legalNameEn: "Organisaation virallinen nimi (EN)",
        businessId: "Y-tunnus",
        overseerContact: "Rekisterin ylläpitäjän sähköpostiosoite",
        overseerAddress: "Rekisterin ylläpitäjän postiosoite",
      },
      resignation: {
        title: "Erottaminen & säännöt",
        rulesUrlFi: "Organisaation sääntöjen URL-osoite (FI)",
        rulesUrlEn: "Organisaation sääntöjen URL-osoite (EN)",
        rule: "Organisaation sääntö jäsenen erottamisesta (esim. §67)",
        defaultReasonFi: "Oletussyy erottamiselle (FI)",
        defaultReasonEn: "Oletussyy erottamiselle (EN)",
      },
      privacyPolicy: {
        title: "Rekisteri- ja tietosuojaseloste",
        fi: "Suomeksi",
        en: "Englanniksi",
      },
      images: {
        title: "Logo (SVG) ja Favicon (PNG)",
        logoLight: "Logo (Vaalea tila)",
        logoDark: "Logo (Tumma tila)",
        faviconLight: "Favicon (Vaalea tila)",
        faviconDark: "Favicon (Tumma tila)",
        current: "Nykyinen:",
      },
      save: "Tallenna",

      oidc: {
        title: "Sovellukset",
        description: "Hallinnoi sovelluksia, joihin voi kirjautua jäsenrekisterin tunnuksilla OpenID Connectin kautta.",
        newClient: "Uusi sovellus",
        emptyState: "Ei vielä sovelluksia.",
        clientId: "Asiakastunnus (Client ID)",
        claims: "Väitteet (Claims)",
        redirectUris: "Uudelleenohjaus-URIt",
        endpoints: {
          button: "Päätepisteet",
          title: "OIDC-päätepisteet",
          description: "Tämän tunnistautumispalvelun julkiset OIDC-päätepisteet.",
          discovery: "Palvelun määritykset",
          authorization: "Valtuutuspäätepiste",
          token: "Token-päätepiste",
          userinfo: "Käyttäjätietojen päätepiste",
          jwks: "Julkiset avaimet (JWKS)",
          logout: "Uloskirjautumisen päätepiste",
          openLink: "Avaa linkki",
          copyLink: "Kopioi linkki",
        },
        form: {
          createTitle: "Luo uusi sovellus",
          editTitle: "Muokkaa: {name}",
          applicationName: "Sovelluksen nimi",
          applicationNamePlaceholder: "esim. Killan foorumi",
          redirectUrisPlaceholder: "esim. https://example.com/oauth/callback",
          openidClaims: "OpenID-väitteet",
          signInRules: "Kuka voi kirjautua?",
          requireGroup: "Vaadi vähintään yksi valituista ryhmistä",
          groupHint: "Valitse vähintään yksi ryhmä. Arkistoidut ryhmät eivät anna pääsyä.",
          changed: "Sovelluksen asetuksia on muutettu. Päivitä sivu ennen tallentamista.",
          selectedGroups: "Kirjautumiseen riittää yksi ryhmistä",
          shareGroups:
            "Valittujen ryhmien nimet näkyvät kaikille suostumussivulla. Sovellus saa tiedon jäsenyyksistä vain käyttäjän luvalla.",
          membersOnly: "Vain jäsenille",
          membersOnlyDescription:
            "Vain käyttäjät, joilla on voimassa oleva jäsenyys, voivat kirjautua tähän sovellukseen.",
        },
        secret: {
          newTitle: "Uusi asiakassalaisuus luotu",
          newDescription: "Kopioi tämä salaisuus talteen nyt. Sitä ei näytetä enää uudelleen:",
          regenerate: "Uusi salaisuus",
          regenerateTitle: "Uusitaanko asiakassalaisuus?",
          regenerateWarning:
            "Uuden salaisuuden luominen mitätöi nykyisen asiakassalaisuuden ja peruu kaikki sovelluksen voimassa olevat poletit välittömästi. Tätä toimintoa ei voi peruuttaa.",
        },
        delete: {
          title: "Poistetaanko sovellus?",
          description:
            "Oletko varma, että haluat poistaa tämän OIDC-sovelluksen? Kaikki sovelluksen uudelleenohjausosoitteet, luvat ja aktiiviset poletit poistetaan lopullisesti. Tätä toimintoa ei voi peruuttaa.",
        },
        toast: {
          copiedToClipboard: "Kopioitu leikepöydälle!",
          createSuccess: "OIDC-asiakas luotu!",
          updateSuccess: "OIDC-asiakas päivitetty!",
          deleteSuccess: "OIDC-asiakas poistettu!",
          newSecret: "Uusi asiakassalaisuus luotu!",
        },
        error: {
          clientNotFound: "Asiakassovellusta ei löytynyt.",
          unauthorized: "Ei valtuuksia",
          interactionNotFound: "Suostumusistuntoa ei löytynyt tai se on vanhentunut.",
          interactionExpired: "Suostumusistunto on vanhentunut.",
        },
      },
    },

    members: {
      title: "Jäsenrekisteri",
      description: "Hallinnoi yksittäisiä jäseniä",
      listTitle: "Jäsenet",
      count: "{count} {{jäsen|jäsentä}}",
      homeMunicipality: "Kotikunta: {homeMunicipality}",
      membershipType: "Jäsenyyden tyyppi: {membershipType}",
      userId: "Käyttäjätunnus",
      userIdentifier: "Tunnus",

      // Table
      table: {
        search: "Hae jäseniä...",
        copyAsText: "Kopioi tekstinä",
        copied: "Kopioitu!",
        export: "Vie",
        exportCurrentView: "Vie nykyinen näkymä (CSV)",
        exportSelectedRows: "Vie valitut rivit (CSV) ({count})",
        customExport: "Mukautettu vienti...",
        googleGroupsSection: "Google Groups",
        stripEmailAliases: "Poista sähköpostialiakset",
        googleGroupsLanguageHint: "Jäsenet, joilla ei ole kieltä valittuna, menevät suomenkielisille listoille.",
        exportGoogleGroup: "Vie {list:string} ({language:string})",
        googleGroupLanguage: {
          finnish: "suomi",
          english: "englanti",
        },
        exported: "Viety!",
        exportDialog: {
          title: "Vie jäseniä",
          filtersTitle: "Rajaa jäsenet",
          transformationsTitle: "Tietojen muunnokset",
          stripAliasesHelp: "Poistaa +aliakset sähköpostiosoitteista vain CSV-viennissä.",
          targetScope: "Vietävät rivit",
          allFiltered: "Kaikki jäsenet ({count})",
          selectedOnly: "Vain valitut jäsenet ({count})",
          noMatchingMembers: "Valituilla suodattimilla ei löytynyt yhtään jäsentä.",
          filterYear: "Vuosi:",
          filterType: "Jäsentyyppi:",
          filterStatus: "Tila:",
          filterEmailAllowed: "Vain sähköpostiluvan antaneet",
          columnsTitle: "Vietävät sarakkeet",
          selectAllColumns: "Valitse kaikki",
          resetColumns: "Palauta oletukset",
          cancel: "Peruuta",
          downloadCsv: "Lataa CSV",
          exportSummary: "Viedään {count} {{jäsen|jäsentä}}",
          columns: {
            firstNames: "Etunimet",
            lastName: "Sukunimi / Yhdistys",
            email: "Sähköposti",
            secondaryEmails: "Toissijaiset sähköpostit",
            membershipType: "Jäsentyyppi",
            status: "Tila",
            period: "Jäsenyyskausi",
            municipality: "Kotikunta",
            preferredLanguage: "Asiointikieli",
            emailAllowed: "Sähköpostilupa",
            createdAt: "Luotu",
            stripeId: "Stripe-tunniste",
          },
        },
        filterYear: "Vuosi:",
        filterType: "Tyyppi:",
        filterStatus: "Tila:",
        filterEmailAllowed: "Sähköpostit:",
        emailAllowed: "Sallittu",
        emailNotAllowed: "Ei sallittu",
        all: "Kaikki",
        active: "Aktiivinen",
        resigned: "Eronnut",
        rejected: "Hylätty",
        awaitingApproval: "Odottaa hyväksyntää",
        awaitingPayment: "Odottaa maksua",
        notRenewed: "Ei uusinut",
        notRenewedHint:
          "Aktiiviset jäsenet, joiden kausi on päättynyt eikä uutta jäsenyyttä ole aktiivisena tai hyväksyttävänä. Kunniajäsenet eivät näy.",
        checkFirst: "Tarkista ensin",
        checkFirstHint:
          "Tilillä on yhdistämisehdotus, jossa vain toisella tilillä on tämän kauden jäsenyys. Jäsen on ehkä maksanut toisella tilillä.",

        // Column headers
        name: "Nimi",
        email: "Sähköposti",
        membershipType: "Jäsenyyden tyyppi",
        status: "Tila",

        // Row details
        membershipsCount: "{count} {{jäsenyys|jäsenyyttä}}",
        userDetails: "Käyttäjän tiedot",
        userIdLabel: "Käyttäjätunnus:",
        emailLabel: "Sähköposti:",
        secondaryEmailsLabel: "Toissijaiset sähköpostit:",
        municipalityLabel: "Kotikunta:",
        preferredLanguageLabel: "Ensisijainen kieli:",
        emailAllowedLabel: "Sähköpostit sallittu:",
        yes: "Kyllä",
        no: "Ei",

        // Membership details
        memberships: "Jäsenyydet",
        membershipsOf: "{filtered} / {total} jäsenyyttä",
        typeLabel: "Tyyppi:",
        periodLabel: "Kausi:",
        priceLabel: "Hinta:",
        statusLabel: "Tila:",
        createdLabel: "Luotu:",
        stripeSessionLabel: "Stripe-istunto:",
        descriptionLabel: "Perustelut:",
        descriptionFallback: "Ei perusteluja",

        // Actions
        approve: "Hyväksy",
        reject: "Hylkää",
        reactivate: "Aktivoi uudelleen",
        changeMembershipType: "Korjaa jäsenyysluokka",
        deemResigned: "Katso eronneeksi",
        resignMembership: "Erota",

        // Pagination
        otherStatuses: "Muut tilat",
        otherYears: "Muut",
        allYears: "Kaikki vuodet",
        allTypes: "Kaikki tyypit",
        clearFilters: "{count} {{jäsen|jäsentä}} · Tyhjennä",
        showing: "Näytetään {start}–{end} / {total} jäsentä",
        previous: "Edellinen",
        next: "Seuraava",

        // Bulk actions
        selectAll: "Valitse kaikki",
        selectRow: "Valitse rivi",
        selectedCount: "{count} valittu",
        bulkApprove: "Hyväksy ({count})",
        bulkDeemResigned: "Katso eronneeksi ({count})",
        clearSelection: "Tyhjennä valinta",

        // Confirmation dialogs — bulk
        confirmApproveTitle: "Hyväksy {count} jäsentä",
        confirmApproveDescription: "Haluatko varmasti hyväksyä seuraavat jäsenet?",
        confirmDeemResignedTitle: "Katso {count} jäsentä eronneeksi",
        confirmDeemResignedDescription:
          "Haluatko varmasti katsoa seuraavat jäsenet eronneiksi? Syy tallennetaan lokiin.",
        deemResignedSkipsRenewed:
          "{count} valituista ohitetaan: jäsenyys on uusittu tai jäsen ei maksa jäsenmaksua (kunniajäsen).",
        confirm: "Vahvista",
        cancel: "Peruuta",

        // Confirmation dialogs — individual
        confirmApproveSingleTitle: "Hyväksy jäsenyys",
        confirmApproveSingleDescription: "Haluatko hyväksyä jäsenen {name} jäsenyyden?",
        confirmDeemResignedSingleTitle: "Katso jäsen eronneeksi",
        confirmDeemResignedSingleDescription: "Haluatko katsoa jäsenen {name} eronneeksi?",
        confirmResignSingleTitle: "Erota jäsen",
        confirmResignSingleDescription: "Haluatko kirjata jäsenen {name} eroamisen?",
        confirmRejectSingleTitle: "Hylkää jäsenyys",
        confirmRejectSingleDescription: "Haluatko hylätä jäsenen {name} hakemuksen?",
        confirmReactivateSingleTitle: "Aktivoi jäsenyys uudelleen",
        confirmReactivateSingleDescription: "Haluatko aktivoida jäsenen {name} jäsenyyden uudelleen?",
        changeMembershipTypeTitle: "Korjaa jäsenyysluokka",
        changeMembershipTypeDescription: "Valitse oikea jäsenyysluokka jäsenelle {name}.",
        newMembershipType: "Uusi jäsenyysluokka",
        changeMembershipTypeNote:
          "Voit valita vain saman kauden samanhintaisen jäsenyysluokan. Alkuperäisen ostoksen tietoja ei muuteta Stripessä.",
        noCompatibleMembershipType: "Tälle kaudelle ei ole saatavilla toista samanhintaista jäsenyysluokkaa.",
        membershipTypeChanged: "Jäsenyysluokka korjattu",
        reasonLabel: "Syy (tallennetaan lokiin)",
        deemResignedDefaultReason: "Eronneeksi katsominen (sääntöjen 8 § 2 mom.) — jäsenmaksu maksamatta",
      },

      // Add member
      addMember: "Lisää jäsen",
      memberType: "Jäsenen tyyppi",
      person: "Henkilö",
      association: "Yhdistys",
      organizationName: "Yhdistyksen nimi",
      organizationDetails: "Yhdistyksen tiedot",
      selectMembership: "Valitse jäsenyys",
      initialStatus: "Alkutila",
      initialStatusDescription: "Odottaa hyväksyntää vaatii hallituksen hyväksynnän ennen jäsenyyden aktivointia",
      memberCreated: "Jäsen lisätty onnistuneesti",

      // Server errors
      memberNotFound: "Jäsentä ei löytynyt",
      membershipNotFound: "Jäsenyyttä ei löytynyt",
      duplicateMembership: "Käyttäjällä on jo jäsenyys tälle kaudelle",
      cannotChangeMembershipTypeFromStatus: "Vain hyväksyntää odottavan tai aktiivisen jäsenyyden voi korjata",
      membershipTypeChangePeriodMismatch: "Jäsenyysluokkien on oltava samalta kaudelta",
      membershipTypeUnchanged: "Valitse toinen jäsenyysluokka",
      membershipTypeChangeRequiresStripePrice: "Molemmilla jäsenyysluokilla on oltava Stripe-hinta",
      membershipTypeChangePriceMismatch: "Jäsenyysluokkien hinnan ja valuutan on oltava samat",
      membershipTypeChangePriceCheckFailed: "Jäsenyyksien hintoja ei voitu tarkistaa Stripestä",
      membershipTypeChangeConflict: "Jäsenyys muuttui muokkauksen aikana. Yritä uudelleen.",
      notAwaitingApproval: "Jäsentä ei voi hyväksyä tästä tilasta",
      cannotReject: "Jäsentä ei voi hylätä tästä tilasta",
      cannotDeemResigned: "Jäsentä ei voi katsoa eronneeksi tästä tilasta",
      cannotResign: "Jäsenen eroamista ei voi kirjata tästä tilasta",
      cannotReactivate: "Vain eronneet tai hylätyt jäsenyydet voidaan aktivoida uudelleen",
      noMembersAwaitingApproval: "Yksikään jäsen ei odota hyväksyntää",
      noMembersCanBeResigned: "Yhtään jäsentä ei voi katsoa eronneeksi",
      noMembersCanBeReactivated: "Yhtään jäsentä ei voi aktivoida uudelleen",
    },

    import: {
      title: "Tuo jäseniä",
      description: "Tuo jäseniä CSV-tiedostosta",
      step1: "1. Lataa CSV-tiedosto",
      step2: "2. Tarkista ja ratkaise",
      step3: "3. Tuo",
      csvFile: "CSV-tiedosto",
      expectedColumns: "Odotetut sarakkeet:",
      optional: "valinnainen",
      existingMemberships: "Olemassa olevat jäsenyydet tietokannassa:",
      matchNote: "CSV-rivit yhdistetään tyypin + alkamispäivän perusteella. Puuttuvat jäsenyydet voidaan luoda alla.",
      availableTypeIds: "Käytettävissä olevat jäsenyystyyppitunnisteet:",
      start: "Alkaa:",
      end: "Loppu:",
      validationErrors: "Vahvistusvirheet:",
      success: "Tuonti onnistui!",
      successCount: "Tuotiin {successCount} / {totalRows} {{jäsen|jäsentä}}",
      viewErrors: "Näytä {errorCount} {{virhe|virhettä}}",
      failed: "Tuonti epäonnistui",
      preview: "Tuonnin esikatselu",
      uniqueUsers: "Uniikkeja käyttäjiä (luotu tai päivitetty):",
      recordsToCreate: "Luotavia jäsentietueita:",
      willBeActive: "Merkitään aktiivisiksi:",
      willBeResigned: "Merkitään eronneiksi:",
      note: "Huom: Olemassa olevien käyttäjien tiedot päivitetään. Päällekkäiset jäsentietueet (sama käyttäjä + jäsenyys) ohitetaan.",
      dataPreview: "CSV-datan esikatselu",
      firstNames: "Etunimet",
      lastName: "Sukunimi",
      municipality: "Kotikunta",
      email: "Sähköposti",
      membershipType: "Jäsenyyden tyyppi",
      startDate: "Alkamispäivä",
      showingRows: "Näytetään ensimmäiset 10 / {rowCount} riviä",
      noRows: "Ei tuotavia rivejä",
      uploadPrompt: "Lataa CSV-tiedosto esikatselua varten",
      importing: "Tuodaan...",
      importButton: "Tuo {count} {{jäsen|jäsentä}}",
      // Analysis categories
      matched: "Yhdistetty",
      matchedDesc: "{count} {{rivi|riviä}} yhdistetty olemassa oleviin jäsenyyksiin",
      unmatched: "Ratkaisua tarvitaan",
      unmatchedDesc: "{count} {{rivi|riviä}} tarvitsee jäsenyysratkaisun",
      errors: "Virheet",
      errorsDesc: "{count} {{rivi|riviä}} sisältää vahvistusvirheitä",
      // Unmatched resolution
      unmatchedMemberships: "Puuttuvat jäsenyydet",
      unmatchedMembershipsDesc: "Seuraavia jäsenyystyypin + alkamispäivän yhdistelmiä ei löydy tietokannasta:",
      quickCreate: "Pikaluo",
      quickCreateDesc: "Luo legacy-jäsenyys (päättyy {endDate})",
      linkToExisting: "Yhdistä olemassa olevaan",
      selectMembership: "Valitse jäsenyys...",
      createAllMissing: "Luo kaikki puuttuvat jäsenyydet",
      creating: "Luodaan...",
      created: "Luotu!",
      linked: "Yhdistetty",
      createFailed: "Jäsenyyden luonti epäonnistui",
      rowsAffected: "koskee {count:number} {{riviä|riviä}}",
      resolveToImport: "Ratkaise kaikki puuttuvat rivit mahdollistaaksesi tuonnin",
      invalidDataFormat: "Virheellinen datamuoto",
      csvColumnsMismatch: "CSV-sarakkeet eivät vastaa odotettuja: {columns:string}",
      csvMissingColumns: "Puuttuvat pakolliset sarakkeet: {columns:string}",
      csvUnknownColumns: "Tuntemattomat sarakkeet: {columns:string}",
      invalidTypeIdsError:
        "Virheelliset jäsenyystyyppitunnisteet: {invalidTypes:string}. Käytettävissä: {availableIds:string}",
      rowError: "Rivi {row:number}: {message:string}",
      rowErrorDetail: "Rivi {row:number} ({email:string}): {error:string}",
      or: "tai",
      statusHeader: "Tila",
      pending: "Odottaa",
    },

    groups: {
      intro: "Ryhmiin voi lisätä nykyisiä käyttäjiä muuttamatta rekisterin käyttöoikeuksia.",
      newGroup: "Uusi ryhmä",
      editGroup: "Muokkaa ryhmää",
      slug: "Tunniste",
      slugHint:
        "Tunnistetta ei voi muuttaa. Käytä pieniä kirjaimia (a–z) ja numeroita. Erota osat pisteellä, yhdysmerkillä tai alaviivalla.",
      taken: "Tunniste on jo käytössä.",
      name: "Näyttönimi",
      description: "Kuvaus",
      empty: "Ryhmiä ei vielä ole.",
      archived: "Arkistoitu",
      archivedHint: "Arkistoitu. Ryhmän jäsenyydet eivät ole voimassa.",
      archive: "Arkistoi",
      restore: "Palauta",
      signInApps: "Jäsenyys voi antaa kirjautumisoikeuden seuraaviin sovelluksiin: {apps}.",
      via: "Ryhmän kautta:",
      include: "Lisää ryhmä",
      included: "Mukana olevat ryhmät",
      includedIn: "Mukana ryhmissä:",
      includeTitle: "Lisää ryhmä ryhmään {parent:string}",
      includeHint: "Valitun ryhmän nykyiset ja tulevat jäsenet kuuluvat myös tähän ryhmään.",
      searchGroups: "Hae ryhmiä",
      noCandidates: "Lisättäviä ryhmiä ei löytynyt.",
      includeSummary: "Ryhmä {child:string} ({count:number} {{jäsen|jäsentä}}) lisätään ryhmään {parent:string}.",
      unlink: "Irrota",
      unlinkTitle: "Irrotetaanko {child:string} ryhmästä {parent:string}?",
      unlinkHint:
        "Vain tämän ryhmän kautta mukana olevat menettävät jäsenyytensä ja sen tuomat oikeudet. Irrotettava ryhmä säilyy ennallaan.",
      linkFailed: "Muutosta ei voitu tallentaa. Tarkista, että ryhmät ovat aktiivisia eivätkä jo sisällä toisiaan.",
      directAndVia: "Suoraan ja ryhmän kautta:",
      inherited: "Jo jäsenenä toisen ryhmän kautta",
      alsoDirect: "Lisää nämä käyttäjät myös suoraan",
      remains: "Jäsenyys säilyy seuraavien ryhmien kautta: {groups:string}.",
      archiveHint: "Arkistointi poistaa käytöstä tämän ryhmän kautta saadut oikeudet.",
      restoreHint: "Palautus ottaa tämän ryhmän kautta saadut oikeudet uudelleen käyttöön.",
      members: "Ryhmän jäsenet",
      noMembers: "Ryhmässä ei ole vielä jäseniä.",
      remove: "Poista",
      removeMembers: "Poista jäseniä",
      removeFrom: "Poistetaanko käyttäjä ryhmästä {group:string}?",
      add: "Lisää käyttäjiä",
      addMembers: "Lisää jäseniä",
      search: "Hae nimellä tai sähköpostiosoitteella",
      selected: "Valittu {count:number}",
      paste: "Liitä sähköpostiosoitteet pilkulla, puolipisteellä tai rivinvaihdolla erotettuina",
      preview: "Esikatsele",
      previewChanges: "Esikatsele muutokset",
      matches: "Lisättävät käyttäjät",
      toRemove: "Poistettavat jäsenet",
      duplicates: "Ohitettavat kaksoiskappaleet",
      unmatched: "Tuntemattomat osoitteet",
      apply: "Lisää ryhmään ({count:number})",
      applyChanges: "Toteuta muutokset ({count:number})",
      tooMany: "Voit lisätä ryhmään enintään {limit:number} käyttäjää kerralla.",
      stale: "Valintaa ei voitu tallentaa. Tarkista ryhmä ja esikatsele käyttäjät uudelleen.",
      table: {
        name: "Nimi",
        slug: "Tunniste",
        members: "Jäsenet",
        description: "Kuvaus",
        actions: "Toiminnot",
      },
    },
    users: {
      title: "Hallinnoi käyttäjiä",
      description: "Hallinnoi käyttäjätilejä ja ylläpitäjiä",
      adminsSection: "Ylläpitäjät",
      usersSection: "Käyttäjät",

      table: {
        search: "Hae käyttäjiä...",
        id: "ID",
        email: "Sähköposti",
        name: "Nimi",
        role: "Rooli",
        lastActive: "Viimeksi aktiivinen",
        actions: "Toiminnot",
        never: "Ei koskaan",
        promote: "Ylennä ylläpitäjäksi",
        demote: "Poista ylläpitäjyys",
        merge: "Yhdistä käyttäjät",
        noUsers: "Ei käyttäjiä",
        noResults: "Ei hakutuloksia",
        showing: "Näytetään {start:number}–{end:number} / {total:number} käyttäjää",
        roleAdmin: "Ylläpitäjä",
        roleReadonly: "Lukuoikeus",
        roleNone: "Käyttäjä",
      },

      // Server errors
      userNotFound: "Käyttäjää ei löytynyt",
      cannotDemoteLastAdmin: "Viimeisen ylläpitäjän ylläpitäjyyttä ei voi poistaa",
      cannotChangeOwnRole: "Et voi muuttaa omaa rooliasi",
      cannotMergeSelf: "Käyttäjää ei voi yhdistää itsensä kanssa",
      primaryUserNotFound: "Kohdekäyttäjää ei löytynyt",
      secondaryUserNotFound: "Lähdekäyttäjää ei löytynyt",
      primaryEmailMismatch: "Kohdetilin sähköpostin vahvistus ei täsmää",
      secondaryEmailMismatch: "Lähdetilin sähköpostin vahvistus ei täsmää",
      cannotMergeOverlapping:
        'Yhdistäminen epäonnistui: Molemmilla käyttäjillä on jäsenyys "{type:string}" samalle ajanjaksolle ({startDate:string} - {endDate:string})',
      cannotMergeGroupAssignments: "Tilejä ei voi yhdistää, koska ainakin toisella on ryhmäjäsenyys.",
      cannotMergeBothUsedApps:
        "Yhdistäminen estetty: molemmilla tileillä on kirjauduttu sovelluksiin (lähde: {secondaryApps:string}; kohde: {primaryApps:string}). Sovellukset tuntevat tilit erikseen, joten yhdistäminen katkaisisi toisen tilin yhteyden niihin.",

      merge: {
        title: "Yhdistä käyttäjät",
        description: "Yhdistä kaksi käyttäjätiliä yhteen. Lähdetilin kaikki tiedot siirretään kohdetilille.",
        selectSecondary: "Valitse lähdetili",
        selectSecondaryPlaceholder: "Hae lähdetiliä sähköpostilla tai nimellä...",
        selectSourcePrompt: "Valitse lähdetili alta",
        clearSource: "Poista lähdetilin valinta",
        swapAccounts: "Vaihda lähde- ja kohdetili keskenään",
        primaryUser: "Kohde",
        secondaryUser: "Lähde",
        willBeMerged: "Seuraavat siirretään lähdetililtä kohdetilille:",
        memberships: "Kaikki jäsenyydet",
        secondaryEmails: "Kaikki toissijaiset sähköpostit",
        passkeys: "Kaikki avainkoodit",
        meetingAttendance: "Kokousten läsnäolot",
        sharedMeetingsTitle: "Molemmat tilit osallistuivat samaan kokoukseen",
        sharedMeetingsDescription:
          "Läsnäolot yhdistetään yhdeksi osallistujaksi kokouksissa: {meetings}. Yleensä tämä tarkoittaa, että sama henkilö on merkitty kahdesti, joten tarkista läsnäolot yhdistämisen jälkeen.",
        losesRoleTitle: "Ylläpitorooli katoaa",
        losesRoleDescription:
          "Yhdistetylle tilille jää kohdetilin rooli ({target:string}), ei lähdetilin roolia ({source:string}). Vaihda tilit keskenään, jos haluat säilyttää lähdetilin roolin.",
        appsTitle: "Sovellukset, joihin on kirjauduttu",
        appsNone: "ei yhtään",
        appsKeepSecondary:
          "Vain lähdetilillä on kirjauduttu sovelluksiin, joten sen tilitietue säilytetään, jotta sovellukset tunnistavat käyttäjän. Se saa kohdetilin sähköpostiosoitteen, ja kohdetili yhdistetään siihen.",
        primaryEmailWillBecome: "Lähdetilin sähköposti muuttuu kohdetilin toissijaiseksi sähköpostiksi",
        confirmByTyping: "Vahvista kirjoittamalla molemmat sähköpostiosoitteet:",
        irreversibleWarning:
          "Tätä toimintoa ei voi perua. Tileistä tulee yksi tili, joka säilyttää kohdetilin sähköpostiosoitteen, ja lähdetilin sähköpostista tulee toissijainen sähköpostiosoite. Molemmat tilit kirjataan täältä ulos kaikilla laitteilla; sovellukset, joihin on jo kirjauduttu, pysyvät kirjautuneina.",
        typePrimaryEmail: "Kirjoita kohdetilin sähköposti",
        typeSecondaryEmail: "Kirjoita lähdetilin sähköposti",
        cancel: "Peruuta",
        mergeUsers: "Yhdistä käyttäjät",
        merging: "Yhdistetään...",
        success: "Käyttäjät yhdistetty onnistuneesti!",
        overlappingMembershipsError:
          "Yhdistäminen epäonnistui: molemmilla käyttäjillä on jäsenyys samalle ajanjaksolle",
        noOverlappingMemberships: "Ei päällekkäisiä jäsenyyksiä - yhdistäminen on turvallista",
        checkingMemberships: "Tarkistetaan jäsenyyksiä...",
      },
      yearStrip: {
        caption: "Jäsenyydet lukuvuosittain",
        merged: "Tulos",
        empty: "Kummallakaan tilillä ei ole jäsenyyksiä.",
        blocksMerge: "Estää yhdistämisen",
        conflictTitle: "Tilejä ei voi vielä yhdistää",
        conflictDescription:
          "Molemmilla on sama jäsenyys voimassa tai kesken: {memberships}. Merkitse toinen eronneeksi tai hylätyksi jäsenrekisterissä ja yritä sitten uudelleen.",
      },
      suggestions: {
        title: "Yhdistämisehdotukset",
        description:
          "Tilit, jotka todennäköisesti kuuluvat samalle henkilölle. Ensin parit, joissa vain toisella tilillä on tämän kauden jäsenyys.",
        highlightLabel: "Korostettu teksti",
        highlightExplainer: "osoittaa täsmäävän nimen tai sähköpostin osan.",
        count: "{count} {{pari|paria}}",
        notRenewed: "Ei uusinut",
        notRenewedHint: "Tämä tili ei ole uusinut jäsenyyttään, kun taas toisella tilillä on tämän kauden jäsenyys.",
        sourceNotRenewed: "Lähde ei uusinut",
        sourceNotRenewedHint:
          "Tämä lähdetili ei ole uusinut jäsenyyttään, kun taas kohdetilillä on tämän kauden jäsenyys.",
        targetNotRenewed: "Kohde ei uusinut",
        targetNotRenewedHint:
          "Kohdetili ei ole uusinut jäsenyyttään, kun taas tällä lähdetilillä on tämän kauden jäsenyys.",
        weak: "Heikko osuma",
        weakHint: "Vain @-merkkiä edeltävä osa täsmää. Esimerkiksi info@-osoitteet täsmäävät näin sattumalta.",
        commonName: "Yleinen nimi: {count} tiliä",
        commonNameHint: "Usealla tilillä on sama nimi, joten kyseessä voi olla kaksi eri henkilöä.",
        pastOverlap: "Päällekkäinen jäsenyys",
        pastOverlapHint:
          "Molemmilla tileillä on sama jäsenyys voimassa tai kesken, joten kyse on todennäköisesti eri henkilöistä.",
        differentActiveMemberships: "Eri aktiiviset jäsenyydet",
        differentActiveMembershipsHint: "Molemmilla tileillä on tällä hetkellä eri aktiiviset jäsenyydet.",
        showYears: "Jäsenyydet",
        review: "Avaa yhdistäminen",
        dismiss: "Eri henkilöt",
        dismissed: "Ehdotus piilotettu",
        dismissFailed: "Ehdotuksen piilottaminen epäonnistui",
        showMore: "Näytä {count} lisää",
        loading: "Etsitään saman henkilön tilejä…",
        loadFailed: "Ehdotuksia ei voitu ladata",
        likelyMatches: "Todennäköiset osumat",
        badge: "{count} {{yhdistämisehdotus|yhdistämisehdotusta}}",
      },
    },

    verifyQr: {
      title: "Tarkista jäsenen QR-koodi",
      description: "Skannaa jäsenten QR-koodeja tarkistaaksesi jäsenyyden tilan",
      startScanning: "Aloita skannaus",
      stopScanning: "Lopeta skannaus",
      scanInstructions: "Osoita kamera jäsenen QR-koodiin",
      cameraError: "Kameraan ei saatu yhteyttä. Tarkista käyttöoikeudet.",
      invalidQr: "Virheellinen QR-koodi. Tätä koodia ei tunnisteta.",
      verifyError: "QR-koodin tarkistus epäonnistui. Yritä uudelleen.",
      userInfo: "Jäsenen tiedot",
      memberships: "Jäsenyydet",
      noMemberships: "Jäsenyyksiä ei löytynyt",
      scanNext: "Skannaa seuraava",
      closeScanner: "Sulje skanneri",
    },
    meetings: {
      title: "Kokoukset",
      description: "Seuraa killan kokouksen läsnäolijoita.",
      runningMeetings: "Käynnissä",
      upcomingMeetings: "Tulevat kokoukset",
      noUpcomingMeetings: "Ei tulevia kokouksia.",
      pastMeetings: "Menneet kokoukset",
      meetingTitle: "Kokouksen nimi",
      create: "Luo kokous",
      scheduledStart: "Suunniteltu alkamisaika",
      actualStart: "Todellinen alkamisaika",
      scheduledFor: "Suunniteltu {time}",
      started: "Alkoi {time}",
      notStarted: "Ei vielä alkanut",
      statusRunning: "Käynnissä",
      closed: "Suljettu",
      closedAt: "Suljettu {time}. Perustellut korjaukset ovat edelleen mahdollisia.",
      meetingTimes: "Kokouksen ajat",
      createdAt: "Luotu {time}",
      editTimes: "Muokkaa aikoja",
      saveTimes: "Tallenna ajat",
      startNow: "Aloita kokous",
      recess: "Tauko",
      shortRecess: "Lyhyt tauko",
      longRecess: "Pitkä tauko",
      startRecess: "Aloita tauko",
      shortRecessHint: "Merkitse ulos vain poistujat",
      longRecessHint: "Merkitse kaikki ulos nyt ja palaajat takaisin sisään",
      endRecess: "Jatka kokousta",
      recessMode: "Tila",
      recessStart: "Tauon alku",
      recessEnd: "Tauon loppu",
      recessCancelled: "Peruttu",
      saveRecess: "Tallenna tauko",
      ongoing: "käynnissä",
      recessSince: "{mode} alkaen {time}",
      recessEntriesPending: "Tauon aikana tehdyt saapumismerkinnät tulevat voimaan, kun kokous jatkuu.",
      recessGuidance:
        "Lyhyellä tauolla merkitään vain poistujat ulos. Pitkän tauon alussa kaikki merkitään ulos, ja palaajat merkitään uudelleen sisään.",
      editRecess: "Muokkaa taukoa",
      cancelRecess: "Peru tauko",
      restoreRecess: "Palauta tauko",
      recessCorrectionHistory: "Tauon korjaushistoria",
      longRecessConfirmTitle: "Aloitetaanko pitkä tauko?",
      longRecessConfirmDescription:
        "Kaikki paikalla olevat merkitään ulos tauon alkuhetkellä. Merkitse palaajat uudelleen sisään, kun kokous jatkuu.",
      pendingReentry: "Saapui tauolla",
      pendingStart: "Saapui ennen kokouksen alkua",
      attendanceEffectiveAt: "lasketaan alkaen {time}",
      noAttendanceEffect: "ei vaikutusta läsnäoloon",
      presentNow: "Paikalla: {members} jäsentä, {guests} vierasta",
      attendedTotal: "Osallistui: {members} jäsentä, {guests} vierasta",
      timePresent: "Läsnä yhteensä",
      firstArrival: "Saapui",
      lastDeparture: "Poistui",
      untilEnd: "Loppuun asti",
      inRoom: "Salissa nyt: {count}",
      export: "Vie",
      downloadEvents: "Tapahtumaloki CSV",
      close: "Sulje kokous",
      reopen: "Avaa kokous uudelleen",
      closeConfirmTitle: "Suljetaanko kokous?",
      closeConfirmDescription:
        "Sulkemisen jälkeen uusia saapumisia tai poistumisia ei voi merkitä. Perustellut korjaukset ovat edelleen mahdollisia, ja kokouksen voi avata uudelleen.",
      search: "Etsi nimellä tai sähköpostilla",
      loadingRegistry: "Ladataan jäsenrekisteriä…",
      retry: "Yritä uudelleen",
      registryLoadFailed: "Jäsenrekisterin lataus epäonnistui. Vain vieraita voi lisätä.",
      searchHint:
        "Enter merkitsee valitun henkilön sisään tai ulos, nuolinäppäimet vaihtavat valintaa. Ctrl+Z kumoaa viimeisimmän merkinnän.",
      scanQr: "Skannaa QR-koodi",
      scanningIn: "Skannataan sisään",
      scanningOut: "Skannataan ulos",
      switchToScanOut: "Vaihda: skannaa ulos",
      switchToScanIn: "Vaihda: skannaa sisään",
      suggestScanOut: "Merkitsetkö poistuneita? Vaihda skannaamaan ulos alta.",
      suggestScanIn: "Merkitsetkö saapuvia? Vaihda skannaamaan sisään alta.",
      scanIn: "Sisään",
      scanOut: "Ulos",
      scanRecording: "Tallennetaan läsnäoloa...",
      scanFailed: "Skannausta ei voitu tallentaa. Tarkista osallistujalista ennen uutta yritystä.",
      scanAlreadyIn: "On jo merkitty saapuneeksi",
      scanAlreadyOut: "On jo merkitty poistuneeksi",
      scanClosed: "Kokous on suljettu",
      scanQueued: "Ei yhteyttä palvelimeen. Skannaus on jonossa ja lähetetään automaattisesti.",
      scansQueued: "{count:number} jonossa",
      queuedScanFailed: "Jonossa ollutta skannausta ei tallennettu: {reason:string}",
      addGuestNamed: 'Lisää "{name}" vieraaksi ja merkitse saapuneeksi',
      guest: "Vieras",
      checkIn: "Merkitse saapuneeksi",
      checkOut: "Merkitse poistuneeksi",
      checkedIn: "{name} merkitty saapuneeksi",
      checkedOut: "{name} merkitty poistuneeksi",
      undo: "Kumoa",
      attendees: "Osallistujat",
      noAttendees: "Ketään ei ole vielä merkitty saapuneeksi.",
      filterAll: "Kaikki",
      filterPresent: "Paikalla",
      filterAway: "Poissa",
      filterGuests: "Vieraat",
      person: "Henkilö",
      membership: "Jäsenyys",
      status: "Tila",
      lastAction: "Viimeisin merkintä",
      noMembership: "Ei voimassa olevaa jäsenyyttä",
      present: "Paikalla",
      away: "Poissa",
      addMissedAction: "Lisää puuttuva merkintä",
      correction: "Lisää perusteltu korjaus",
      correctAction: "Korjaa merkintä",
      effectiveTime: "Voimaantuloaika",
      correctionReason: "Korjauksen syy",
      editAttendee: "Muokkaa henkilöä",
      moreActions: "Lisää toimintoja",
      editAttendeeDescription:
        "Korjaa nimi tai yhdistä jäseneen. Muutos koskee kaikkia henkilön merkintöjä tässä kokouksessa.",
      attendeeNameOrMember: "Vieraan nimi tai jäsenen haku",
      attendeeMergeHint: "{name} on jo tässä kokouksessa. Merkinnät yhdistetään yhdelle henkilölle.",
      attendeeUpdated: "Henkilön tiedot korjattu",
      direction: "Suunta",
      entered: "Saapui",
      left: "Poistui",
      saveCorrection: "Tallenna korjaus",
      undoAction: "Kumoa merkintä",
      redoAction: "Palauta merkintä",
      voidedAction: "Kumottu",
      corrected: "Korjattu",
      originalAction: "Alkuperäinen merkintä",
      correctionHistory: "Korjaushistoria",
      undoLast: "Kumoa viimeisin",
      redoLast: "Palauta viimeisin kumottu",
      undoDone: "Merkintä kumottu",
      restoreDone: "Merkintä palautettu",
      history: "Tapahtumaloki",
      sourceManual: "käsin",
      sourceScan: "skannaus",
      sourceCorrection: "korjaus",
      meetingStartedLog: "Kokous alkoi",
      meetingClosedLog: "Kokous suljettiin",
      recessStartedLog: "{mode} alkoi",
      recessEndedLog: "Tauko päättyi, kokous jatkuu",
      actionWarnings:
        "Läsnäolotapahtumissa on {count} ristiriitaa. Tarkista ne ennen kuin käytät lukuja päätöksenteossa.",
      duplicateIn: "Saapuminen, vaikka henkilö oli jo paikalla",
      outWithoutIn: "Poistuminen, vaikka henkilö ei ollut paikalla",
    },
  },

  // OIDC
  oidc: {
    consent: {
      title: "OIDC-suostumus",
      introduction: "Sovellus pyytää lupaa lukea tietojasi.",
      signInPrompt: "Ole hyvä ja kirjaudu sisään jatkaaksesi.",
      signInAction: "Siirry kirjautumiseen",
      switchAccount: "Vaihda tiliä",
      accountId: "Tilisi tunniste",
      groupSharing: "Sovellus näkee, mihin näistä ryhmistä kuulut nyt ja jatkossa.",
      groupsNow: "Näkyy nyt",
      groupsRestored: "Näkyy, jos jäsenyys aktivoituu uudelleen",
      groupsLater: "Näkyy, jos liityt",
      noGroupsNow: "Et kuulu tällä hetkellä yhteenkään näistä ryhmistä.",
      noGroupsSelected: "Ryhmätietoja ei jaeta.",
      requestedPermissions: "Mitä sovellus näkee",
      groupRequired: "Et kuulu kirjautumiseen vaadittuun ryhmään.",
      allowAccess: "Salli pääsy",
      deny: "Hylkää",
      membersOnly: "Tämä sovellus on vain jäsenille, joilla on voimassa oleva jäsenyys.",
      getMembership: "Hanki jäsenyys",
      reauthRequired: "Sovellus pyytää sinua kirjautumaan uudelleen ennen jatkamista.",
      signInAgain: "Kirjaudu uudelleen",
    },
    error: {
      title: "Tunnistautumisvirhe",
      genericDescription:
        "Tunnistautumisessa tapahtui virhe. Sovelluksen ylläpitäjät voivat tutkia asiaa virhetunnisteen avulla.",
      errorCode: "Virhetunniste",
    },
  }, // Common
  common: {
    save: "Tallenna",
    delete: "Poista",
    deleteFailed: "Poistaminen epäonnistui",
    edit: "Muokkaa",
    cancel: "Peruuta",
    actions: "Toiminnot",
    create: "Luo",
    select: "Valitse",
    loading: "Ladataan...",
    optional: "valinnainen",
    onePerLine: "(yksi per rivi)",
    copyUri: "Kopioi URI",
    required: "Pakollinen",
    fieldRequired: "Tämä kenttä on pakollinen",
    close: "Sulje",
    done: "Valmis",
  },

  // Error page
  error: {
    title: "Hups! Jotain meni pieleen",
    notFound: "Sivua ei löytynyt",
    notFoundDescription: "Etsimääsi sivua ei ole olemassa tai se on siirretty.",
    serverError: "Palvelinvirhe",
    genericError: "Tapahtui virhe",
    errorCode: "Virhekoodi: {code}",
    backToHome: "Takaisin etusivulle",
    tryAgain: "Yritä uudelleen",

    // Form/API validation errors
    notAuthenticated: "Ei tunnistautunut",
    tooManyRequests: "Liian monta pyyntöä",
    tooManyRequestsNetwork:
      "Liian monta pyyntöä. Tämä voi johtua verkkoliikenteestä tai useista yrityksistä. Yritä myöhemmin tai eri verkon kautta.",
    unauthorized: "Ei valtuuksia",
    resourceNotFound: "Ei löytynyt",
    updateFailed: "Tietojen päivittäminen epäonnistui",
  },

  // Documents & Legal
  documents: {
    footer: {
      privacyPolicy: "Rekisteri- ja tietosuojaseloste",
    },
  },
} satisfies BaseTranslation;

export default fi;
