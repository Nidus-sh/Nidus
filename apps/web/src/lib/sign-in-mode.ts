export type SignInOptionsLike = {
  found: boolean;
  ssoAddonEnabled: boolean;
  ssoConfigured: boolean;
  microsoftEnabled: boolean;
  passwordEnabled: boolean;
} | null | undefined;

/** Which sign-in controls to show for a company slug. Unknown (loading) shows Microsoft as before. */
export function signInMode(options: SignInOptionsLike) {
  if (options === undefined) {
    return { showPassword: false, showMicrosoft: true, showUnconfigured: false };
  }
  if (!options || !options.found) {
    return { showPassword: false, showMicrosoft: false, showUnconfigured: false };
  }
  return {
    showPassword: options.passwordEnabled,
    showMicrosoft: options.microsoftEnabled,
    showUnconfigured: !options.passwordEnabled && !options.microsoftEnabled,
  };
}
