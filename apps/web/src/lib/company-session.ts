let companySlug = "";

export function setCompanySlug(slug: string) {
  companySlug = slug.trim().toLowerCase();
  if (typeof document === "undefined") {
    return;
  }
  document.cookie = companySlug
    ? `itam_company=${encodeURIComponent(companySlug)}; Path=/; SameSite=Lax`
    : "itam_company=; Path=/; Max-Age=0; SameSite=Lax";
}

export function getCompanySlug() {
  return companySlug;
}
