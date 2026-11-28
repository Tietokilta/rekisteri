import * as v from "valibot";
import { ADMIN_ROLE_VALUES } from "#lib/shared/enums.js";

export const updateUserRoleSchema = v.object({
  userId: v.pipe(v.string(), v.minLength(1)),
  role: v.picklist(ADMIN_ROLE_VALUES),
});

export const mergeUsersSchema = v.object({
  primaryUserId: v.pipe(v.string(), v.minLength(1)),
  secondaryUserId: v.pipe(v.string(), v.minLength(1)),
  confirmPrimaryEmail: v.pipe(v.string(), v.email()),
  confirmSecondaryEmail: v.pipe(v.string(), v.email()),
});

export const mergeMeetingConflictsSchema = v.object({
  primaryUserId: v.pipe(v.string(), v.minLength(1)),
  secondaryUserId: v.pipe(v.string(), v.minLength(1)),
});

export const dismissMergeSuggestionSchema = v.pipe(
  v.object({
    userAId: v.pipe(v.string(), v.minLength(1)),
    userBId: v.pipe(v.string(), v.minLength(1)),
  }),
  v.check(({ userAId, userBId }) => userAId !== userBId),
);
