import { createStudyIssueError, STUDY_LIMITS } from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator, t } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { afterEach, describe, expect, it } from "vitest";
import { describeStudyOpError, studyApiErrorText, studyErrorText } from "./studyErrorText";

describe("studyErrorText", () => {
    afterEach(() => installSourceTranslatorForTests());

    it("理由のある失敗は、表示言語の文にする", async () => {
        const error = createStudyIssueError({ code: "storageQuotaExceeded" }, "quota exceeded");
        expect(studyErrorText(error)).toBe("ブラウザの保存容量が足りません");
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(studyErrorText(error)).toBe("Not enough browser storage space.");
        setActiveTranslator(createTranslator("zh-TW", await loadCatalog("zh-TW")));
        expect(studyErrorText(error)).not.toMatch(/[ぁ-ん]/);
    });

    it("ブラウザの診断の文が無ければ、失敗した操作を示す", async () => {
        const failed = createStudyIssueError(
            { code: "storageFailed", operation: "list" },
            "IndexedDB list failed",
        );
        expect(studyErrorText(failed)).toBe(
            "ブラウザ内への保存に失敗しました: 一覧の読み込みに失敗しました",
        );
        const withDetail = createStudyIssueError(
            { code: "storageUnavailable", operation: "open", detail: "The operation failed" },
            "IndexedDB open failed",
        );
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(studyErrorText(withDetail)).toBe(
            "Browser storage is unavailable: The operation failed",
        );
    });

    it("包み直した例外の cause の理由も読む", () => {
        const inner = createStudyIssueError({ code: "studyNotFound" }, "Study not found: x");
        expect(studyErrorText(new Error("wrapped", { cause: inner }))).toBe(
            "研究ノートがありません",
        );
    });

    it("理由の無い例外は message を、Error でない値は fallback を返す", () => {
        expect(studyErrorText(new Error("Failed to fetch"))).toBe("Failed to fetch");
        expect(studyErrorText("boom", "作れませんでした")).toBe("作れませんでした");
        expect(studyErrorText("boom")).toBe("boom");
    });

    it("知らない理由の例外は message を返す", () => {
        const error = Object.assign(new Error("newer reason"), { studyIssue: { code: "future" } });
        expect(studyErrorText(error)).toBe("newer reason");
    });
});

describe("describeStudyOpError", () => {
    it.each([
        [
            "commentBytes",
            "studiesPage.detail.commentTooLongError",
            "desktop.study.limit.commentBytes",
        ],
        ["nodesPerStudy", "studiesPage.detail.nodeLimitError", "desktop.study.limit.nodesPerStudy"],
        ["lineLength", "studiesPage.detail.moveLimitError", "desktop.study.limit.lineLength"],
        ["titleLength", "studiesPage.detail.titleLimitError", "desktop.study.limit.titleLength"],
        ["treeBytes", "studiesPage.detail.recordTooLargeError", "desktop.study.limit.treeBytes"],
        [
            "layerResultsBytes",
            "studiesPage.detail.analysisResultsLimitError",
            "desktop.study.limit.layerResultsBytes",
        ],
    ] as const)("既知の上限 %s は権限エラーより先に案内する", (limit, web, desktop) => {
        const error = Object.assign(new Error("limit reached"), { limit, code: "not_found" });
        expect(describeStudyOpError(error, "web")).toBe(t(web));
        expect(describeStudyOpError(error, "desktop")).toBe(t(desktop));
    });

    it("解析設定の上限は Desktop だけ件数を出す", () => {
        const error = Object.assign(new Error("layers limit"), { limit: "layersPerStudy" });
        expect(describeStudyOpError(error, "web")).toBe(
            t("studiesPage.detail.analysisSettingsLimitError"),
        );
        expect(describeStudyOpError(error, "desktop")).toBe(
            t("desktop.study.limit.layersPerStudy", { count: STUDY_LIMITS.layersPerStudy }),
        );
    });

    it("別名の上限と not_found は Web だけ専用の案内を出す", () => {
        const aliasLimit = Object.assign(new Error("alias limit"), { limit: "aliasesPerLayer" });
        const missing = Object.assign(new Error("missing"), { code: "not_found" });
        expect(describeStudyOpError(aliasLimit, "web")).toBe(
            t("studiesPage.detail.modelSettingsLimitError"),
        );
        expect(describeStudyOpError(aliasLimit, "desktop")).toBe(
            t("desktop.study.saveError", { detail: "alias limit" }),
        );
        expect(describeStudyOpError(missing, "web")).toBe(
            t("studiesPage.detail.savePermissionError"),
        );
        expect(describeStudyOpError(missing, "desktop")).toBe(
            t("desktop.study.saveError", { detail: "missing" }),
        );
    });

    it.each([
        [null, "null"],
        [Object.assign(new Error("unknown limit"), { limit: "constructor" }), "unknown limit"],
        [
            createStudyIssueError({ code: "storageQuotaExceeded" }, "quota exceeded"),
            "ブラウザの保存容量が足りません",
        ],
    ] as const)("専用の案内がなければ保存エラーに詳細を添える", (error, detail) => {
        expect(describeStudyOpError(error, "web")).toBe(
            t("studiesPage.detail.saveError", { detail }),
        );
        expect(describeStudyOpError(error, "desktop")).toBe(
            t("desktop.study.saveError", { detail }),
        );
    });
});

describe("studyApiErrorText", () => {
    afterEach(() => installSourceTranslatorForTests());

    it("レート制限はコードから表示言語の文にする", async () => {
        const limited = { error: "RATE_LIMITED", message: "Too many requests" };
        expect(studyApiErrorText(limited, "HTTP 429")).toBe(
            "操作が多すぎます。しばらく待ってからお試しください",
        );
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(studyApiErrorText(limited, "HTTP 429")).toBe(
            "Too many requests. Wait a moment and try again.",
        );
    });

    it("ほかのエラーはサーバーの message、無ければ fallback を返す", () => {
        expect(studyApiErrorText({ error: "FORBIDDEN", message: "denied" }, "HTTP 403")).toBe(
            "denied",
        );
        expect(studyApiErrorText({}, "HTTP 502")).toBe("HTTP 502");
    });
});
