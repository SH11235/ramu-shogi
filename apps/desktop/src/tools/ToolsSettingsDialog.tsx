import { t } from "@shogi/i18n";
import {
    Button,
    ChoiceGroup,
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
    ListRow,
    ListRows,
} from "@shogi/ui";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import { PathText } from "./PathText";
import { toolDisplayName } from "./toolCatalog";
import type { ToolList } from "./toolList";
import type { OnCloseSetting, ToolSummary, ToolsSettings } from "./types";

function Group({ label, children }: { label: string; children: ReactNode }): ReactElement {
    return (
        <section className="flex flex-col gap-2 border-t border-border pt-4">
            <h3 className="text-sm font-medium text-wafuu-sumi">{label}</h3>
            {children}
        </section>
    );
}

/** 同梱と外部の両方にある名前ごとに、外部の版をまとめる。 */
function externalAlternatives(all: readonly ToolSummary[]): ToolSummary[] {
    const bundled = new Set(
        all.filter((tool) => tool.source === "bundled").map((tool) => tool.name),
    );
    return all.filter((tool) => tool.source === "external" && bundled.has(tool.name));
}

/** ツールの設定。変えたらその場で保存する。 */
export function ToolsSettingsDialog({
    open,
    onOpenChange,
    toolList,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    toolList: ToolList;
}): ReactElement {
    const { client, host } = useToolsRuntime();
    const [canKeepRunning, setCanKeepRunning] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const { settings, all, reload } = toolList;

    useEffect(() => {
        if (!open) return;
        let current = true;
        client.tools_platform().then(
            (platform) => {
                if (current) setCanKeepRunning(platform.keeps_running_after_exit);
            },
            () => {},
        );
        return () => {
            current = false;
        };
    }, [client, open]);

    const save = (next: ToolsSettings) => {
        setSaving(true);
        setError(null);
        client
            .tools_settings_set(next)
            .then(reload, (failure: unknown) => setError(errorDetail(failure)))
            .finally(() => setSaving(false));
    };

    const alternatives = externalAlternatives(all);
    const closeOptions: { value: OnCloseSetting; label: string }[] = [
        { value: "ask", label: t("desktop.toolsSettings.askOnCloseButton") },
        ...(canKeepRunning
            ? [
                  {
                      value: "keep_running" as const,
                      label: t("desktop.toolsSettings.keepOnCloseButton"),
                  },
              ]
            : []),
        { value: "stop", label: t("desktop.toolsSettings.stopOnCloseButton") },
    ];

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex w-[min(600px,calc(100%-24px))] flex-col gap-4">
                <DialogHeader className="flex-row items-center justify-between gap-3">
                    <DialogTitle>{t("desktop.toolsSettings.title")}</DialogTitle>
                    <DialogClose asChild>
                        <Button variant="ghost" size="sm">
                            {t("common.closeButton")}
                        </Button>
                    </DialogClose>
                </DialogHeader>
                {settings && (
                    <>
                        <Group label={t("desktop.toolsSettings.onCloseLabel")}>
                            <ChoiceGroup
                                size="sm"
                                disabled={saving}
                                options={closeOptions}
                                value={
                                    settings.on_close === "keep_running" && !canKeepRunning
                                        ? "ask"
                                        : settings.on_close
                                }
                                onChange={(value) => save({ ...settings, on_close: value })}
                            />
                        </Group>
                        <Group label={t("desktop.toolsSettings.externalDirLabel")}>
                            <div className="flex flex-wrap items-center gap-2">
                                {settings.external_tools_dir ? (
                                    <PathText
                                        path={settings.external_tools_dir}
                                        className="flex-1 text-wafuu-sumi"
                                    />
                                ) : (
                                    <p className="flex-1 text-sm text-wafuu-sumi-light">
                                        {t("desktop.toolsSettings.externalDirNoneMessage")}
                                    </p>
                                )}
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={saving}
                                    onClick={() => {
                                        void host
                                            .pickPath({
                                                kind: "open_dir",
                                                extensions: [],
                                                currentPath: settings.external_tools_dir,
                                            })
                                            .then((picked) => {
                                                if (picked !== null) {
                                                    save({
                                                        ...settings,
                                                        external_tools_dir: picked,
                                                    });
                                                }
                                            });
                                    }}
                                >
                                    {t("desktop.toolsSettings.chooseDirButton")}
                                </Button>
                                {settings.external_tools_dir && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={saving}
                                        onClick={() =>
                                            save({
                                                ...settings,
                                                external_tools_dir: null,
                                                prefer_external: [],
                                            })
                                        }
                                    >
                                        {t("desktop.toolsSettings.clearDirButton")}
                                    </Button>
                                )}
                            </div>
                            <p className="text-xs text-wafuu-sumi-light">
                                {t("desktop.toolsSettings.externalDirHint")}
                            </p>
                        </Group>
                        {settings.external_tools_dir && (
                            <Group label={t("desktop.toolsSettings.sourceTitle")}>
                                {alternatives.length === 0 ? (
                                    <p className="text-sm text-wafuu-sumi-light">
                                        {t("desktop.toolsSettings.sourceEmptyMessage")}
                                    </p>
                                ) : (
                                    <ListRows>
                                        {alternatives.map((tool) => {
                                            const external =
                                                tool.available &&
                                                settings.prefer_external.includes(tool.name);
                                            return (
                                                <ListRow
                                                    key={tool.id}
                                                    className="min-h-12"
                                                    trailing={
                                                        <ChoiceGroup
                                                            size="sm"
                                                            disabled={saving || !tool.available}
                                                            options={[
                                                                {
                                                                    value: "bundled",
                                                                    label: t(
                                                                        "desktop.toolsSettings.bundledSourceButton",
                                                                    ),
                                                                },
                                                                {
                                                                    value: "external",
                                                                    label: t(
                                                                        "desktop.toolsSettings.externalSourceButton",
                                                                    ),
                                                                },
                                                            ]}
                                                            value={
                                                                external ? "external" : "bundled"
                                                            }
                                                            onChange={(value) =>
                                                                save({
                                                                    ...settings,
                                                                    prefer_external: [
                                                                        ...settings.prefer_external.filter(
                                                                            (name) =>
                                                                                name !== tool.name,
                                                                        ),
                                                                        ...(value === "external"
                                                                            ? [tool.name]
                                                                            : []),
                                                                    ],
                                                                })
                                                            }
                                                        />
                                                    }
                                                >
                                                    <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1.5">
                                                        <span className="truncate text-sm font-medium text-wafuu-sumi">
                                                            {toolDisplayName(tool.name)}
                                                        </span>
                                                        {!tool.available && (
                                                            <span className="truncate text-xs text-wafuu-sumi-light">
                                                                {t(
                                                                    "desktop.toolsSettings.externalUnavailableMessage",
                                                                    {
                                                                        reason:
                                                                            tool.unavailable_reason ??
                                                                            "",
                                                                    },
                                                                )}
                                                            </span>
                                                        )}
                                                    </div>
                                                </ListRow>
                                            );
                                        })}
                                    </ListRows>
                                )}
                            </Group>
                        )}
                    </>
                )}
                {(error ?? toolList.error) && (
                    <p role="alert" className="text-xs text-destructive">
                        {t("desktop.toolsSettings.saveError", {
                            detail: error ?? toolList.error ?? "",
                        })}
                    </p>
                )}
            </DialogContent>
        </Dialog>
    );
}
