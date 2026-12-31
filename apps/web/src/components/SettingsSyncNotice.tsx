import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { WarningIcon } from "@shogi/ui/presentation/shell-icons";
import { Button } from "@shogi/ui/primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { createContext, type ReactElement, type ReactNode, useContext } from "react";
import { HEADER_TOUCH_AREA_CLASS } from "./headerTouchArea";

interface SettingsSync {
    syncError: string | null;
    isRechecking: boolean;
    retrySync: () => void;
}

const SettingsSyncContext = createContext<SettingsSync>({
    syncError: null,
    isRechecking: false,
    retrySync: () => {},
});

export function SettingsSyncProvider({
    children,
    ...sync
}: SettingsSync & { children: ReactNode }): ReactElement {
    return (
        <SettingsSyncContext value={sync}>
            {children}
            {/* 印は見出しを省く画面では隠れるので、読み上げはどの画面でも同じここから知らせる。
                確かめ直した結果が同じ文でも読み上げるよう、確かめている間は外す */}
            {sync.syncError && !sync.isRechecking && (
                <div role="alert" className="sr-only">
                    {sync.syncError}
                </div>
            )}
        </SettingsSyncContext>
    );
}

export const useSettingsSyncError = (): string | null => useContext(SettingsSyncContext).syncError;

/**
 * 設定の同期が止まっていることを知らせる印。押すと理由と「再確認」を重ねて出す。どの画面も帯の高さを
 * 引いた残りで組んでいるので、帯の上下に行を足さない。`container` はメニューの中に置くときに渡す。
 */
export function SettingsSyncNotice({
    container,
}: {
    container?: HTMLElement | null;
}): ReactElement | null {
    const { syncError, isRechecking, retrySync } = useContext(SettingsSyncContext);
    if (!syncError) return null;
    const label = t("app.settingsSync.errorLabel");
    return (
        <Popover>
            <PopoverTrigger
                aria-label={label}
                title={label}
                className={cn(
                    HEADER_TOUCH_AREA_CLASS,
                    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-sm text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:focus-ring",
                )}
            >
                <WarningIcon />
                <span
                    className={cn(
                        "hidden whitespace-nowrap",
                        // メニューは横向きのスマホだけ幅が広い。帯は lg より狭いと文字まで入らない。
                        container === undefined ? "lg:inline" : "landscape-phone:inline",
                    )}
                >
                    {label}
                </span>
            </PopoverTrigger>
            <PopoverContent
                container={container}
                align="start"
                collisionPadding={16}
                aria-label={label}
                className="flex flex-col items-start gap-3 text-sm leading-relaxed"
            >
                <p>{syncError}</p>
                {/* disabled にすると焦点が外れ、結果が出たときに続けて押せない */}
                <Button
                    type="button"
                    variant="outline"
                    aria-disabled={isRechecking}
                    onClick={isRechecking ? undefined : retrySync}
                    className="min-w-28 aria-disabled:cursor-default aria-disabled:opacity-50"
                >
                    {t(
                        isRechecking
                            ? "app.settingsSync.recheckingMessage"
                            : "app.wasm.recheckButton",
                    )}
                </Button>
            </PopoverContent>
        </Popover>
    );
}
