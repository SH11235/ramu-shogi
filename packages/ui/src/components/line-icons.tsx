import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";

function LineIcon({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            className={cn("h-4 w-4 shrink-0", className)}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}

/** 盤の向きを入れ替える。対局画面の反転ボタンと同じ上下の矢印。 */
export function FlipBoardIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M7 4v16" />
            <path d="m3 8 4-4 4 4" />
            <path d="M17 20V4" />
            <path d="m21 16-4 4-4-4" />
        </LineIcon>
    );
}

export function UndoIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
        </LineIcon>
    );
}

export function CopyIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <rect x="8" y="8" width="12" height="12" rx="2" />
            <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
        </LineIcon>
    );
}

export function CheckIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="m5 12 5 5 9-10" />
        </LineIcon>
    );
}

export function EvalChartIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M4 4v16h16" />
            <path d="m7 15 4-5 3 3 5-6" />
        </LineIcon>
    );
}

/** 研究ノート。棋譜を研究ノートで開く操作に使う。 */
export function StudyNoteIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
            <path d="M5 17a3 3 0 0 1 3-3h11" />
            <path d="M9 8h6" />
        </LineIcon>
    );
}

/** 対局の情報 (対局者・結果・棋戦) を開く。 */
export function InfoIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5" />
            <path d="M12 8h.01" />
        </LineIcon>
    );
}

/** AI のヒント。 */
export function HintIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M9 18h6" />
            <path d="M10 21h4" />
            <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" />
        </LineIcon>
    );
}

/** 設定 (歯車)。 */
export function SettingsGearIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
        </LineIcon>
    );
}

/** 手元のファイル。 */
export function FolderIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </LineIcon>
    );
}

/** クリップボードの棋譜を貼る。 */
export function PasteIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M8 4.5H6.5a1.5 1.5 0 0 0-1.5 1.5v13.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H16" />
            <rect x="8" y="3" width="8" height="4" rx="1" />
            <path d="M9 12h6M9 16h4" />
        </LineIcon>
    );
}

/** 盤の写真や画面の画像。 */
export function PictureIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="8.5" cy="9.5" r="1.5" />
            <path d="m4 18 5.5-5 3.5 3 3-2.5 4.5 4" />
        </LineIcon>
    );
}

/** 将棋の駒。盤に駒を並べる操作に使う。 */
export function ShogiPieceIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M12 3 6.8 6 4.5 21h15L17.2 6z" />
        </LineIcon>
    );
}

/** 表示言語。ヘッダーの言語の切り替えに使う。 */
export function GlobeIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18" />
            <path d="M12 3a14 14 0 0 1 0 18" />
            <path d="M12 3a14 14 0 0 0 0 18" />
        </LineIcon>
    );
}

/** サイトのメニューの項目に添える線の図。名前の左に置き、文字だけの行より項目を見つけやすくする。 */
export function NavPlayIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
            <path d="M12 7 9 8.6 8.5 16.5h7L15 8.6z" />
        </LineIcon>
    );
}

export function NavOnlineIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <circle cx="8" cy="8" r="3" />
            <circle cx="16" cy="8" r="3" />
            <path d="M3 20a5 5 0 0 1 10 0" />
            <path d="M11 20a5 5 0 0 1 10 0" />
        </LineIcon>
    );
}

export function NavRecordsIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M6 3h9l3 3v15H6z" />
            <path d="M9 10h6M9 14h6M9 18h4" />
        </LineIcon>
    );
}

export function NavViewerIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
        </LineIcon>
    );
}

export function CloseIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M6 6l12 12M18 6 6 18" />
        </LineIcon>
    );
}

/** 研究ノート。18px でも縦長のノートと読めるよう、背の線と罫線を入れる (16px の StudyNoteIcon とは別)。 */
export function NavStudyIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <rect x="5" y="3" width="14" height="18" rx="1.5" />
            <path d="M9 3v18M12 8h4M12 12h4" />
        </LineIcon>
    );
}

/** 局面から手が分かれていく形。 */
export function NavBookIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <circle cx="5" cy="12" r="2" />
            <circle cx="19" cy="5" r="2" />
            <circle cx="19" cy="12" r="2" />
            <circle cx="19" cy="19" r="2" />
            <path d="M7 12h10M6.5 10.7C9 8.5 13 5 17 5M6.5 13.3C9 15.5 13 19 17 19" />
        </LineIcon>
    );
}

export function NavTsumeIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M12 3l5.5 3L20 21H4L6.5 6z" />
            <path d="M9 13.5l2.2 2.2L15.5 11" />
        </LineIcon>
    );
}

export function NavAccountIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <circle cx="12" cy="9" r="3.5" />
            <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" />
        </LineIcon>
    );
}

export function ChevronDownIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="m6 9 6 6 6-6" />
        </LineIcon>
    );
}
