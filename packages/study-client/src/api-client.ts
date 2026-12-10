/**
 * 研究ノート API の fetch 実装。
 *
 * 既存の backend 呼び出し（`apps/web` の各ページ）と同じ流儀に合わせている:
 * 同一オリジンの `/api/...`、`credentials: "same-origin"`（セッション Cookie）、
 * 本文は `Content-Type: application/json`。
 */

import type { SetStudyVisibilityRequest } from "@shogi/api-contract";
import { STUDY_API_RATE_LIMITED } from "@shogi/app-core";
import type {
    CreateStudyRequest,
    CreateStudyResponse,
    GetPublicStudyResponse,
    GetStudyResponse,
    ListStudiesParams,
    ListStudiesResponse,
    StudyApiClient,
    StudyApiErrorBody,
    StudyApiResult,
    StudyLimitsResponse,
    StudyOpsRequest,
    StudyOpsResponse,
} from "./api-types";

export interface StudyApiClientOptions {
    /** 既定は `globalThis.fetch`。 */
    fetch?: typeof fetch;
    /** API のオリジン。既定は空文字（同一オリジン）。 */
    baseUrl?: string;
}

/**
 * zone のレート制限は本文が JSON でない HTML なので、本文ではなくステータス 429 でコードを付ける。
 * 利用者に示す文は、表示する側がコードから表示言語で作る。
 */
const RATE_LIMITED_ERROR: StudyApiErrorBody = {
    error: STUDY_API_RATE_LIMITED,
    message: "Too many requests",
};

const readErrorBody = async (response: Response): Promise<StudyApiErrorBody> => {
    try {
        const payload: unknown = await response.json();
        if (payload !== null && typeof payload === "object") {
            return payload as StudyApiErrorBody;
        }
    } catch {
        // 本文が JSON でないエラー（プロキシの 502 など）。
    }
    return {};
};

export function createStudyApiClient(options: StudyApiClientOptions = {}): StudyApiClient {
    const baseUrl = options.baseUrl ?? "";

    const request = async <T>(
        method: "GET" | "POST" | "PUT" | "DELETE",
        path: string,
        body?: unknown,
        credentials: RequestCredentials = "same-origin",
    ): Promise<StudyApiResult<T>> => {
        const doFetch = options.fetch ?? globalThis.fetch;
        let response: Response;
        try {
            response = await doFetch(`${baseUrl}${path}`, {
                method,
                credentials,
                ...(body === undefined
                    ? {}
                    : {
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify(body),
                      }),
            });
        } catch (error) {
            return {
                ok: false,
                status: 0,
                error: {
                    error: "NETWORK_ERROR",
                    message: error instanceof Error ? error.message : String(error),
                },
            };
        }
        if (!response.ok) {
            const error = await readErrorBody(response);
            return {
                ok: false,
                status: response.status,
                error: response.status === 429 ? { ...error, ...RATE_LIMITED_ERROR } : error,
            };
        }
        if (response.status === 204) {
            return { ok: true, status: 204, data: null as T };
        }
        try {
            return { ok: true, status: response.status, data: (await response.json()) as T };
        } catch (error) {
            return {
                ok: false,
                status: 0,
                error: {
                    error: "INVALID_RESPONSE",
                    message: error instanceof Error ? error.message : String(error),
                },
            };
        }
    };

    const studyPath = (studyId: string): string => `/api/studies/${encodeURIComponent(studyId)}`;

    return {
        list(params: ListStudiesParams = {}) {
            const query = new URLSearchParams();
            if (params.limit !== undefined) query.set("limit", String(params.limit));
            if (params.cursor !== undefined) query.set("cursor", params.cursor);
            if (params.originKind !== undefined) query.set("originKind", params.originKind);
            if (params.originRef !== undefined) query.set("originRef", params.originRef);
            const queryText = query.toString();
            const suffix = queryText === "" ? "" : `?${queryText}`;
            return request<ListStudiesResponse>("GET", `/api/studies${suffix}`);
        },
        create(body: CreateStudyRequest) {
            return request<CreateStudyResponse>("POST", "/api/studies", body);
        },
        get(studyId: string) {
            return request<GetStudyResponse>("GET", studyPath(studyId));
        },
        getPublic(studyId: string) {
            return request<GetPublicStudyResponse>(
                "GET",
                `/api/public/studies/${encodeURIComponent(studyId)}`,
                undefined,
                "omit",
            );
        },
        setVisibility(studyId: string, body: SetStudyVisibilityRequest) {
            return request<null>("PUT", `${studyPath(studyId)}/visibility`, body);
        },
        postOps(studyId: string, body: StudyOpsRequest) {
            return request<StudyOpsResponse>("POST", `${studyPath(studyId)}/ops`, body);
        },
        delete(studyId: string) {
            return request<null>("DELETE", studyPath(studyId));
        },
        limits() {
            return request<StudyLimitsResponse>("GET", "/api/studies/limits");
        },
    };
}
