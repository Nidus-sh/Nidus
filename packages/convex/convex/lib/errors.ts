import { ConvexError } from "convex/values";

export type ItamErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "BAD_REQUEST"
  | "MISCONFIGURED"
  | "PASSWORD_CHANGE_REQUIRED";

export function itamError(code: ItamErrorCode, message: string) {
  return new ConvexError({ code, message });
}
