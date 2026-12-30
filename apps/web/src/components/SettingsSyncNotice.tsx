import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { WarningIcon } from "@shogi/ui/presentation/shell-icons";
import { Button } from "@shogi/ui/primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { createContext, type ReactElement, type ReactNode, useContext } from "react";
import { HEADER_TOUCH_AREA_CLASS } from "./headerTouchArea";

interface SettingsSync {
    syncError: string | null;
    retrySync: () => void;
}

const SettingsSyncContext = createContext<SettingsSync>({ syncError: null, retrySync: () => {} });

export function SettingsSyncProvider({
    syncError,
    retrySync,
    children,
}: SettingsSync & { children: ReactNode }): ReactElement {
    return (
        <SettingsSyncContext value={{ syncError, retrySync }}>
            {children}
            {/* 印は見出しを省く画面では隠れるので、読み上げはどの画面でも同じここから知らせる */}
            <div role="alert" className="sr-only">
                {syncError}
            </div>
        </SettingsSyncContext>
    );
}

export const useSettingsSyncError = (): string | null => useContext(SettingsSyncContext).syncError;

/**
 * 設定の同期が止まっていることを知らせる印。押すと理由と「再確認」を重ねて出す。どの画面も帯の高さを
 * 引いた残りで組んでいるので、帯の上下に行を足さない。`container` はシートの中に置くときに渡す。
 */
export function SettingsSyncNotice({
    container,
}: {
    container?: HTMLElement | null;
}): ReactElement | null {
    const { syncError, retrySync } = useContext(SettingsSyncContext);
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
                <span className="hidden whitespace-nowrap lg:inline">{label}</span>
            </PopoverTrigger>
            <PopoverContent
                container={container}
                align="start"
                collisionPadding={16}
                aria-label={label}
                className="flex flex-col items-start gap-3 text-sm leading-relaxed"
            >
                <p>{syncError}</p>
                <Button variant="outline" onClick={retrySync}>
                    {t("app.wasm.recheckButton")}
                </Button>
            </PopoverContent>
        </Popover>
    );
}
