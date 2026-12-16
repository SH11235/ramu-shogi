export interface ValidationScheduler<Input> {
    /** 入力が落ち着くのを待ってから 1 回だけ呼ぶ。待っている間の前の要求は呼ばずに捨てる。 */
    request(input: Input): void;
    dispose(): void;
}

interface SchedulerOptions<Input, Output> {
    delayMs: number;
    run: (input: Input) => Promise<Output>;
    /** どの要求への応答かを取り違えないように、要求した入力も渡す。 */
    onResult: (output: Output, input: Input) => void;
    onError: (error: unknown, input: Input) => void;
}

/**
 * 検証の呼び出しを間引き、最後の要求の応答だけを渡す。
 * 先に出した要求の応答が後から届いても、画面を古い結果に戻さない。
 */
export function createValidationScheduler<Input, Output>(
    options: SchedulerOptions<Input, Output>,
): ValidationScheduler<Input> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let latest = 0;
    let disposed = false;

    const cancelTimer = () => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
    };

    return {
        request(input) {
            if (disposed) return;
            cancelTimer();
            const ticket = ++latest;
            timer = setTimeout(() => {
                timer = null;
                options.run(input).then(
                    (output) => {
                        if (!disposed && ticket === latest) options.onResult(output, input);
                    },
                    (error: unknown) => {
                        if (!disposed && ticket === latest) options.onError(error, input);
                    },
                );
            }, options.delayMs);
        },
        dispose() {
            disposed = true;
            cancelTimer();
        },
    };
}
