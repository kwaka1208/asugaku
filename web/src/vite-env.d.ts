/// <reference types="vite/client" />

// ビルド時に埋め込む Firebase の Web 設定（web/src/lib/firebase.ts）
interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
}

/** fireside の版（v1.0 の形）。web/vite.config.ts が package.json から埋め込む */
declare const __APP_VERSION__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
