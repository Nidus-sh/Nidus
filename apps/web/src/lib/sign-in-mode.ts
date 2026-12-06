export type SignInOptionsLike = {
  found: boolean;
  ssoAddonEnabled: boolean;
  ssoConfigured: boolean;
  microsoftEnabled: boolean;
  passwordEnabled: boolean;
} | null | undefined;

export type SignInMode = {
  /** Email and password form. The default for any slug without working SSO. */
  showPassword: boolean;
  /** "Continue with SSO". Only when the company has SSO turned on and a directory saved. */
  showSso: boolean;
  /** The company exists but neither method is available. */
  showUnconfigured: boolean;
};

/**
 * Which sign-in controls to show for a company slug. Email and password is the
 * default (blank slug, still loading, unknown company, or no SSO). A company
 * with SSO set up gets "Continue with SSO" instead, since the server accepts
 * passwords there only through owner recovery.
 */
export function signInMode(options: SignInOptionsLike): SignInMode {
  if (!options || !options.found) {
    return { showPassword: true, showSso: false, showUnconfigured: false };
  }
  const ssoReady = options.microsoftEnabled && options.ssoConfigured;
  return {
    showPassword: options.passwordEnabled,
    showSso: ssoReady,
    showUnconfigured: !options.passwordEnabled && !ssoReady,
  };
}
