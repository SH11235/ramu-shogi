import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../../button";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "../../dialog";
import { Switch } from "../../switch";
import { PLAY_OUTLINE_BUTTON } from "../play/playStyles";
import type { PassRightsSettings } from "../types";
import { PassRightsFields } from "./PassRightsFields";

interface PassRightsSettingsDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    passRightsSettings: PassRightsSettings;
    onChange: (settings: PassRightsSettings) => void;
    /** 対局中など、変更を受け付けないとき */
    settingsLocked: boolean;
}

/** 変則ルール（パス権）の設定ダイアログ。 */
export function PassRightsSettingsDialog({
    open,
    onOpenChange,
    passRightsSettings,
    onChange,
    settingsLocked,
}: PassRightsSettingsDialogProps): ReactElement {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[min(400px,calc(100%-24px))]">
                <DialogHeader>
                    <DialogTitle>{t("match.passRights.settingsTitle")}</DialogTitle>
                </DialogHeader>
                <div className="flex flex-col gap-4 pt-2">
                    {/* パス権セクション */}
                    <div className="flex flex-col gap-3 p-3 rounded-lg border border-border bg-wafuu-washi/50">
                        <div className="flex items-center justify-between">
                            <label htmlFor="pass-rights-toggle" className="text-sm font-medium">
                                {t("match.passRights.fieldLabel")}
                            </label>
                            <Switch
                                id="pass-rights-toggle"
                                checked={passRightsSettings.enabled}
                                onCheckedChange={(checked) =>
                                    onChange({
                                        ...passRightsSettings,
                                        enabled: checked,
                                    })
                                }
                                disabled={settingsLocked}
                            />
                        </div>
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("match.matchSettings.passRightsDescription")}
                        </p>

                        <div
                            className={cn(
                                "flex flex-col gap-3",
                                !passRightsSettings.enabled && "opacity-50",
                            )}
                        >
                            <PassRightsFields
                                settings={passRightsSettings}
                                onChange={onChange}
                                disabled={settingsLocked || !passRightsSettings.enabled}
                            />
                        </div>
                    </div>
                    <DialogClose asChild>
                        <Button
                            type="button"
                            variant="outline"
                            className={cn(PLAY_OUTLINE_BUTTON, "self-end")}
                        >
                            {t("common.closeButton")}
                        </Button>
                    </DialogClose>
                </div>
            </DialogContent>
        </Dialog>
    );
}
