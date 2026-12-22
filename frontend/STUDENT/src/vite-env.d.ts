/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Build date (YYYY-MM-DD), set in vite.config.ts. */
declare const __BUILD_DATE__: string;
