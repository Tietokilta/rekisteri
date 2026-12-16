import { route } from "#lib/ROUTES.js";
import type { TranslationFunctions } from "#lib/i18n/i18n-types.js";
import type { Locale } from "#lib/i18n/routing.js";
import type { Component } from "svelte";

// Icons from @lucide/svelte
import IdCard from "@lucide/svelte/icons/id-card";
import History from "@lucide/svelte/icons/history";
import CreditCard from "@lucide/svelte/icons/credit-card";
import User from "@lucide/svelte/icons/user";
import ShieldCheck from "@lucide/svelte/icons/shield-check";
import BookUser from "@lucide/svelte/icons/book-user";
import Calendar from "@lucide/svelte/icons/calendar";
import ClipboardList from "@lucide/svelte/icons/clipboard-list";
import Tag from "@lucide/svelte/icons/tag";
import UserCog from "@lucide/svelte/icons/user-cog";
import Users from "@lucide/svelte/icons/users";
import QrCode from "@lucide/svelte/icons/qr-code";
import AppWindow from "@lucide/svelte/icons/app-window";
import Settings from "@lucide/svelte/icons/settings";

// fallow-ignore-next-line unused-type -- imported as `type NavItem` in app-sidebar.svelte, which fallow misses
export interface NavItem {
  title: string;
  href: string;
  icon: Component;
}

export function getMainNavItems(locale: Locale, LL: TranslationFunctions): NavItem[] {
  return [
    {
      title: LL.nav.dashboard(),
      href: route("/[locale=locale]", { locale }),
      icon: IdCard,
    },
    {
      title: LL.nav.membership(),
      href: route("/[locale=locale]/membership", { locale }),
      icon: History,
    },
    {
      title: LL.nav.buyMembership(),
      href: route("/[locale=locale]/new", { locale }),
      icon: CreditCard,
    },
  ];
}

export function getSettingsNavItems(locale: Locale, LL: TranslationFunctions, hasGroups: boolean): NavItem[] {
  const items: NavItem[] = [
    {
      title: LL.nav.profile(),
      href: route("/[locale=locale]/settings/profile", { locale }),
      icon: User,
    },
    {
      // Sign-in addresses, passkeys, other devices and connected apps
      title: LL.nav.account(),
      href: route("/[locale=locale]/settings/account", { locale }),
      icon: ShieldCheck,
    },
  ];
  if (hasGroups) {
    items.push({
      title: LL.settings.myGroups(),
      href: route("/[locale=locale]/settings/groups", { locale }),
      icon: Users,
    });
  }
  return items;
}

export function getAdminNavSections(locale: Locale, LL: TranslationFunctions, oidcEnabled: boolean) {
  const identityItems: NavItem[] = [
    {
      title: LL.nav.admin.users(),
      href: route("/[locale=locale]/admin/users", { locale }),
      icon: UserCog,
    },
    { title: LL.nav.admin.groups(), href: route("/[locale=locale]/admin/groups", { locale }), icon: Users },
  ];
  if (oidcEnabled) {
    identityItems.push({
      title: LL.nav.admin.applications(),
      href: route("/[locale=locale]/admin/applications", { locale }),
      icon: AppWindow,
    });
  }

  return [
    {
      title: LL.nav.admin.membership(),
      items: [
        {
          title: LL.nav.admin.members(),
          href: route("/[locale=locale]/admin/members", { locale }),
          icon: BookUser,
        },
        {
          title: LL.nav.admin.memberships(),
          href: route("/[locale=locale]/admin/memberships", { locale }),
          icon: Calendar,
        },
        {
          title: LL.nav.admin.membershipTypes(),
          href: route("/[locale=locale]/admin/membership-types", { locale }),
          icon: Tag,
        },
        {
          title: LL.nav.admin.meetings(),
          href: route("/[locale=locale]/admin/meetings", { locale }),
          icon: ClipboardList,
        },
        {
          title: LL.nav.admin.verifyQr(),
          href: route("/[locale=locale]/admin/verify-qr", { locale }),
          icon: QrCode,
        },
      ],
    },
    { title: LL.nav.admin.identityAccess(), items: identityItems },
    {
      title: LL.nav.admin.organization(),
      items: [
        {
          title: LL.nav.admin.settings(),
          href: route("/[locale=locale]/admin/settings", { locale }),
          icon: Settings,
        },
      ],
    },
  ];
}
