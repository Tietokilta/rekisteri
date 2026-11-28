import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import {
  createEmailOTP,
  emailCookieName,
  getEmailOTPFromRequest,
  sendOTPEmail,
  setEmailCookie,
  setEmailOTPCookie,
} from "#lib/server/auth/email.js";
import { route } from "#lib/ROUTES.js";

export const load: PageServerLoad = async (event) => {
  const email = event.cookies.get(emailCookieName);
  if (typeof email !== "string") {
    return redirect(302, `${route("/[locale=locale]/settings/account", { locale: event.locals.locale })}#emails`);
  }

  let otp = await getEmailOTPFromRequest(event);
  if (otp === null || Date.now() >= otp.expiresAt.getTime()) {
    otp = await createEmailOTP(email);
    sendOTPEmail(otp.email, otp.code, event.locals.locale);
    setEmailCookie(event, otp.email, otp.expiresAt);
    setEmailOTPCookie(event, otp);
  }
  return {
    email: otp.email,
  };
};
