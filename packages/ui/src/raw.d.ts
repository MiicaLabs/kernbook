declare module "*?raw" {
  const text: string;
  export default text;
}

interface ImportMetaEnv {
  readonly PROD: boolean;
  readonly DEV: boolean;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
  /** Vite's build-time file match; an empty record when nothing matches. */
  glob<T>(pattern: string, options: { eager: true; query: "?url"; import: "default" }): Record<string, T>;
}
