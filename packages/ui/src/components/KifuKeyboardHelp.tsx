import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { KeyboardEvent, ReactElement } from "react";
import { useRef, useState } from "react";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "./dialog";

export function KifuKeyboardIcon(): ReactElement {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            className="size-4"
        >
            <rect x="3" y="6" width="18" height="12" rx="2" />
            <path d="M7 10h.01M10 10h.01M14 10h.01M17 10h.01M8 14h8" />
        </svg>
    );
}

export function useKifuKeyboardHelp() {
    const [open, setOpen] = useState(false);
    const opener = useRef<HTMLElement | null>(null);

    const show = (from: HTMLElement | null): void => {
        opener.current = from;
        setOpen(true);
    };

    const onCloseAutoFocus = (event: Event): void => {
        const target = opener.current;
        opener.current = null;
        if (!target?.isConnected || target.matches(":disabled")) return;
        event.preventDefault();
        target.focus({ preventScroll: true });
    };

    return { open, setOpen, show, onCloseAutoFocus };
}

type HelpState = ReturnType<typeof useKifuKeyboardHelp>;

/** 手送りに割り当て済みのキーだけを案内する。 */
export function KifuKeyboardHelpDialog({ help }: { help: HelpState }): ReactElement {
    const operations = [
        { keys: ["←", "↑"], label: t("match.kifuNavigation.previousButton") },
        { keys: ["→", "↓"], label: t("match.kifuNavigation.nextButton") },
        { keys: ["Home"], label: t("match.kifuNavigation.firstButton") },
        { keys: ["End"], label: t("match.kifuNavigation.lastButton") },
    ];

    return (
        <Dialog open={help.open} onOpenChange={help.setOpen}>
            <DialogContent
                hasDescription
                className="max-w-sm p-4 sm:p-6"
                onCloseAutoFocus={help.onCloseAutoFocus}
            >
                <DialogHeader className="text-left">
                    <DialogTitle>{t("uiMisc.kifuKeyboardHelp.title")}</DialogTitle>
                    <DialogDescription>
                        {t("uiMisc.kifuKeyboardHelp.description")}
                    </DialogDescription>
                </DialogHeader>
                <dl className="my-4 divide-y divide-border border-y border-border">
                    {operations.map(({ keys, label }) => (
                        <div
                            className="flex min-h-10 items-center justify-between gap-3 py-2"
                            key={keys[0]}
                        >
                            <dt className="text-sm">{label}</dt>
                            <dd className="flex flex-wrap justify-end gap-1">
                                {keys.map((key) => (
                                    <kbd
                                        className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs"
                                        key={key}
                                    >
                                        {key}
                                    </kbd>
                                ))}
                            </dd>
                        </div>
                    ))}
                </dl>
                <p className="mb-4 text-xs text-wafuu-sumi-light">
                    {t("uiMisc.kifuKeyboardHelp.scrollHint")}
                </p>
                <DialogClose className="ml-auto block min-h-11 rounded-md border border-border px-3 py-2 text-sm hover:bg-muted focus-visible:focus-ring">
                    {t("uiMisc.kifuKeyboardHelp.close")}
                </DialogClose>
            </DialogContent>
        </Dialog>
    );
}

/** 印字キーのショートカットは、このボタンにフォーカスしている間だけ有効にする。 */
export function KifuKeyboardHelpButton({ className }: { className?: string }): ReactElement {
    const help = useKifuKeyboardHelp();
    const title = t("uiMisc.kifuKeyboardHelp.title");

    const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
        if (
            event.key !== "?" ||
            event.target !== event.currentTarget ||
            event.defaultPrevented ||
            event.repeat ||
            event.nativeEvent.isComposing ||
            event.ctrlKey ||
            event.altKey ||
            event.metaKey ||
            help.open ||
            document.querySelector(
                '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],[role="menu"][data-state="open"]',
            )
        ) {
            return;
        }
        event.preventDefault();
        help.show(event.currentTarget);
    };

    return (
        <>
            <button
                type="button"
                aria-haspopup="dialog"
                aria-label={title}
                title={title}
                className={cn(
                    "inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-background text-wafuu-sumi hover:bg-muted/60 focus-visible:focus-ring",
                    className,
                )}
                onClick={(event) => help.show(event.currentTarget)}
                onKeyDown={onKeyDown}
            >
                <KifuKeyboardIcon />
            </button>
            <KifuKeyboardHelpDialog help={help} />
        </>
    );
}
