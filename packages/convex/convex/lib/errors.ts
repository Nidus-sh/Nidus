import { ConvexError } from "convex/values";

export type ItamErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "BAD_REQUEST"
  /** The value is valid but taken, e.g. an asset tag another asset uses. */
  | "CONFLICT"
  | "MISCONFIGURED"
  | "PASSWORD_CHANGE_REQUIRED";

export function itamError(code: ItamErrorCode, message: string) {
  return new ConvexError({ code, message });
}
