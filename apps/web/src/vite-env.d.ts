/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CONVEX_URL: string;
  readonly VITE_CONVEX_SITE_URL: string;
  readonly VITE_SITE_URL: string;
  readonly VITE_APEX_DOMAIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
