declare module "*?raw" {
  const text: string;
  export default text;
}

declare module "*.webp" {
  const url: string;
  export default url;
}

interface ImportMetaEnv {
  readonly PROD: boolean;
  readonly DEV: boolean;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
