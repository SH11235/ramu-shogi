declare module "*.bin?url&inline" {
    const url: string;
    export default url;
}

interface ImportMetaEnv {
    /** `true` のときだけ、読み取りに自信の無い升をサーバーへ送って読み直せる。 */
    readonly VITE_BOARD_REVIEW?: string;
}
interface ImportMeta {
    readonly env: ImportMetaEnv;
}
