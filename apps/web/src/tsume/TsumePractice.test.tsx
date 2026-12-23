import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { reloadForStaleDeploy } from "../platform/stale-deploy-reload";
import { TsumePractice } from "./TsumePractice";

vi.mock("../platform/stale-deploy-reload", () => ({ reloadForStaleDeploy: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

/** 応答を手元で返せる fetch。止められた取得は、ブラウザと同じく失敗にする */
function stubFetch(): (status: number) => void {
    let respond: (status: number) => void = () => {};
    vi.stubGlobal(
        "fetch",
        (_url: string, { signal }: { signal: AbortSignal }) =>
            new Promise<Response>((resolve, reject) => {
                respond = (status) => resolve(new Response(null, { status }));
                signal.addEventListener("abort", () => reject(signal.reason));
            }),
    );
    return (status) => respond(status);
}

const practice = (
    <TsumePractice
        day={0}
        length={3}
        onLengthChange={() => {}}
        usage={{ place: "home", day: "today" }}
        markOf={() => null}
        onMark={() => {}}
        finished={() => null}
    />
);

it("問題のファイルが新しい版で消えていれば、画面を読み直す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const respond = stubFetch();
    render(practice);
    respond(404);
    await vi.waitFor(() => expect(reloadForStaleDeploy).toHaveBeenCalledOnce());
});

it("読み込みの途中で画面を離れたら、移った先を読み直さない", async () => {
    vi.mocked(reloadForStaleDeploy).mockClear();
    const respond = stubFetch();
    render(practice).unmount();
    respond(404);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reloadForStaleDeploy).not.toHaveBeenCalled();
});
