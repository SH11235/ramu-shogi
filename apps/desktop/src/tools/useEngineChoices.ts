import { t } from "@shogi/i18n";
import { useEffect, useState } from "react";
import { type ToolsClient, useToolsRuntime } from "./client";
import type { EngineChoice } from "./types";

const ENGINE_PREFIX = "engine:";
const cache = new WeakMap<ToolsClient, Promise<EngineChoice[]>>();

function loadChoices(client: ToolsClient): Promise<EngineChoice[]> {
    let pending = cache.get(client);
    if (!pending) {
        pending = client.tools_engine_choices().catch(() => {
            cache.delete(client);
            return [];
        });
        cache.set(client, pending);
    }
    return pending;
}

/** 対局に使えるエンジンの一覧 (同梱と登録済み)。画面をまたいで 1 回だけ読む。 */
export function useEngineChoices(): EngineChoice[] {
    const { client } = useToolsRuntime();
    const [choices, setChoices] = useState<EngineChoice[]>([]);
    useEffect(() => {
        let current = true;
        void loadChoices(client).then((value) => {
            if (current) setChoices(value);
        });
        return () => {
            current = false;
        };
    }, [client]);
    return choices;
}

export function engineReference(choiceId: string): string {
    return `${ENGINE_PREFIX}${choiceId}`;
}

export function engineChoiceLabel(choice: EngineChoice): string {
    return choice.id === "bundled"
        ? t("desktop.toolsForm.bundledEngineLabel")
        : choice.display_name;
}

/** `engine:<id>` の参照を、利用者の言葉 (同梱のエンジン・登録した名前) にする。 */
export function engineReferenceLabel(reference: string, choices: readonly EngineChoice[]): string {
    if (!reference.startsWith(ENGINE_PREFIX)) return reference;
    const id = reference.slice(ENGINE_PREFIX.length);
    const choice = choices.find((candidate) => candidate.id === id);
    if (choice) return engineChoiceLabel(choice);
    return id === "bundled" ? t("desktop.toolsForm.bundledEngineLabel") : id;
}
