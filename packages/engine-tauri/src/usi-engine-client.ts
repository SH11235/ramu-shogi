import type {
    EngineClient,
    EngineEvent,
    EngineEventHandler,
    EngineInitOptions,
    LoadPositionOptions,
    SearchHandle,
    SearchParams,
} from "@shogi/engine-client";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { normalizeEngineEvent } from "./engine-event";

/**
 * SFEN の盤面に先手・後手の玉が 1 枚ずつあるか。玉を取る手は無いので、開始局面で決まる。
 * 通常の探索は玉の無い局面を扱えない（rshogi などは panic する）ので、go を送る前に確かめる。
 */
function sfenHasBothKings(sfen: string): boolean {
    const board = sfen.trim();
    if (board === "startpos") return true;
    const placement = board.replace(/^sfen\s+/, "").split(/\s+/)[0] ?? "";
    return placement.includes("K") && placement.includes("k");
}

/** 止めた探索の bestmove を待つ上限（ミリ秒）。 */
const STOP_BESTMOVE_WAIT_MS = 3_000;

interface UsiEngineClientOptions {
    registrationId: string;
}

/**
 * 外部USIエンジン用の EngineClient 実装。
 * init() で usi_engine_start を呼び、sessionId ベースで通信する。
 */
export function createUsiEngineClient(options: UsiEngineClientOptions): EngineClient {
    const { registrationId } = options;

    let sessionId: string | null = null;
    let unlisten: UnlistenFn | null = null;
    let positionHasBothKings = true;
    const listeners = new Set<EngineEventHandler>();

    const assertSession = (): string => {
        if (!sessionId) {
            throw new Error("Engine not initialized. Call init() first.");
        }
        return sessionId;
    };

    /**
     * 探索中なら、bestmove（か error）が届くと解決する。USI の stop はコマンドを送るだけで戻るので、止めた
     * 探索の bestmove が次の go の後に届き、次の探索の終わりとして読まれないよう、止めるときにこれを待つ。
     */
    let searching: { done: Promise<void>; finish: () => void } | null = null;
    const finishSearch = (): void => {
        searching?.finish();
        searching = null;
    };
    /**
     * 止めたのに待つ間に bestmove が届かなかった探索の数。その探索の info・bestmove は次の go の後に
     * 届くので、数えた bestmove が届くまでの info・bestmove は捨てる（次の探索のものとして渡さない）。
     * USI では stop に必ず bestmove を返すので、遅れても届く前提にしている。
     */
    let staleSearches = 0;

    const emit = (event: EngineEvent) => {
        if (staleSearches > 0 && (event.type === "info" || event.type === "bestmove")) {
            if (event.type === "bestmove") staleSearches -= 1;
            return;
        }
        if (event.type === "bestmove" || event.type === "error") finishSearch();
        for (const handler of listeners) {
            handler(event);
        }
    };

    // init / dispose の並行呼び出しでセッションが取りこぼされないよう直列化する
    let opChain: Promise<unknown> = Promise.resolve();
    const runExclusive = <T>(fn: () => Promise<T>): Promise<T> => {
        const run = opChain.then(fn);
        opChain = run.then(
            () => undefined,
            () => undefined,
        );
        return run;
    };

    const dropListener = (): void => {
        if (!unlisten) return;
        try {
            unlisten();
        } catch {
            // ignore
        }
        unlisten = null;
    };

    // bestEffort=false では quit の失敗を伝播し、sessionId を保持したまま中断する
    // (識別子を失うと旧プロセスを回収できなくなるため)。Rust 側の quit は
    // 存在しない session_id にも Ok を返す冪等実装なので、失敗 = IPC 異常。
    // bestEffort=true (dispose 用) は終端操作として quit 失敗を無視し sessionId も
    // 消去する — dispose 後のクライアント再利用は想定せず、回収不能を許容する
    const closeSession = async (bestEffort: boolean): Promise<void> => {
        // quit に伴う旧チャネルの EOF エラーイベントを購読者へ流さないよう、
        // 購読解除を先に行う
        dropListener();
        finishSearch();
        staleSearches = 0;
        if (sessionId) {
            const quit = tauriInvoke("usi_engine_quit", { session_id: sessionId });
            if (bestEffort) {
                await quit.catch(() => undefined);
            } else {
                await quit;
            }
            sessionId = null;
        }
    };

    return {
        getBookEngineInfo() {
            return tauriInvoke("usi_engine_record_info", { sessionId: assertSession() });
        },
        // opts.threads は意図的に無視する。外部 USI エンジンのスレッド数は
        // エンジン登録時に保存したオプション (usi_engine_start が isready 前に適用)
        // を優先し、UI の自動解決値で無条件に上書きしない。厳格な USI エンジンは
        // isready 後の setoption を反映しないため、起動後に送っても保証がない
        async init(opts?: EngineInitOptions): Promise<void> {
            await runExclusive(async () => {
                // 再初期化 (retry / restartForNnue 等) で呼ばれたとき、旧セッションを
                // quit せずに sessionId を上書きすると外部プロセスがリークする
                await closeSession(false);

                const newSessionId = await tauriInvoke<string>("usi_engine_start", {
                    registration_id: registrationId,
                    ...(opts?.usiThreads !== undefined ? { threads: opts.usiThreads } : {}),
                });

                try {
                    // Subscribe to session-scoped event channel
                    const channel = `engine://usi/${newSessionId}`;
                    unlisten = await tauriListen<EngineEvent>(channel, (evt) => {
                        emit(normalizeEngineEvent(evt.payload));
                    });
                } catch (error) {
                    // 購読に失敗したまま session を持つと誰もイベントを受け取れない。
                    // 起動済みプロセスを残さないよう片付けてから失敗させる
                    try {
                        await tauriInvoke("usi_engine_quit", { session_id: newSessionId });
                    } catch {
                        // quit まで失敗したら識別子を保持し、後続の dispose / 再 init で回収する
                        sessionId = newSessionId;
                    }
                    throw error;
                }
                sessionId = newSessionId;
            });
        },

        async loadPosition(
            sfen: string,
            moves?: string[],
            _options?: LoadPositionOptions,
        ): Promise<void> {
            const sid = assertSession();
            await tauriInvoke("usi_engine_position", {
                session_id: sid,
                sfen,
                moves: moves ?? [],
            });
            positionHasBothKings = sfenHasBothKings(sfen);
        },

        async search(params: SearchParams): Promise<SearchHandle> {
            const sid = assertSession();
            if (!positionHasBothKings) {
                throw new Error("cannot search a position without both kings");
            }
            finishSearch();
            let finish = (): void => {};
            const done = new Promise<void>((resolve) => {
                finish = resolve;
            });
            const current = { done, finish };
            searching = current;
            try {
                await tauriInvoke("usi_engine_go", {
                    session_id: sid,
                    params: {
                        maxDepth: params.limits?.maxDepth,
                        nodes: params.limits?.nodes,
                        btimeMs: params.limits?.btimeMs,
                        wtimeMs: params.limits?.wtimeMs,
                        byoyomiMs: params.limits?.byoyomiMs,
                        bincMs: params.limits?.bincMs,
                        wincMs: params.limits?.wincMs,
                        movetimeMs: params.limits?.movetimeMs,
                        infinite: !params.limits,
                    },
                });
            } catch (error) {
                if (searching === current) finishSearch();
                throw error;
            }
            return {
                cancel: async () => {
                    // 読み終えた探索の stop は、同じセッションで後から始めた探索を止めてしまう。
                    if (searching !== current) return;
                    await tauriInvoke("usi_engine_stop", { session_id: sid }).catch(
                        () => undefined,
                    );
                    // bestmove を返さないエンジンでも、止める操作を待たせ続けない。
                    let timedOut = false;
                    let timer: ReturnType<typeof setTimeout> | undefined;
                    await Promise.race([
                        current.done,
                        new Promise<void>((resolve) => {
                            timer = setTimeout(() => {
                                timedOut = true;
                                resolve();
                            }, STOP_BESTMOVE_WAIT_MS);
                        }),
                    ]);
                    clearTimeout(timer);
                    if (timedOut && searching === current) {
                        staleSearches += 1;
                        finishSearch();
                    }
                },
            };
        },

        async stop(): Promise<void> {
            const sid = assertSession();
            await tauriInvoke("usi_engine_stop", { session_id: sid });
        },

        async setOption(name: string, value: string | number | boolean): Promise<void> {
            const sid = assertSession();
            await tauriInvoke("usi_engine_setoption", {
                session_id: sid,
                name,
                value: String(value),
            });
        },

        async sendButton(name: string): Promise<void> {
            const sid = assertSession();
            await tauriInvoke("usi_engine_send_button", {
                session_id: sid,
                name,
            });
        },

        getSessionId(): string | null {
            return sessionId;
        },

        subscribe(handler: EngineEventHandler): () => void {
            listeners.add(handler);
            return () => {
                listeners.delete(handler);
            };
        },

        async dispose(): Promise<void> {
            await runExclusive(async () => {
                await closeSession(true);
                listeners.clear();
            });
        },
    };
}
