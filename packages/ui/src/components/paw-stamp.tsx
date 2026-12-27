import type { ReactElement } from "react";

/**
 * 盤に押す肉球の判子。掌の部分に短い言葉を白で抜く。`ShogiBoard` の `overlay` に渡す。
 * 飾りなので読み上げない（結果は呼び出し側の文で伝える）。
 */
export function PawStamp({
    label,
    offset,
}: {
    label: string;
    /** 盤の中央からずらすマスの数 (右と下が正) */
    offset?: { x: number; y: number };
}): ReactElement {
    return (
        <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-10 grid place-items-center"
            style={
                offset && {
                    translate: `calc(var(--shogi-cell-size, 48px) * ${offset.x}) calc(var(--shogi-cell-size, 48px) * ${offset.y})`,
                }
            }
        >
            {/* 傾きは外側に付ける（押す動きは transform を上書きするので、内側だけを動かす）。 */}
            <div className="-rotate-6">
                <div className="relative aspect-[5/4] w-[calc(var(--shogi-cell-size,48px)*4.2)] text-wafuu-shu opacity-90 delay-150 duration-300 ease-out fill-mode-both animate-in fade-in zoom-in-150 motion-reduce:animate-none">
                    <svg
                        aria-hidden="true"
                        viewBox="2 3 20 16"
                        fill="currentColor"
                        className="absolute inset-0 h-full w-full"
                    >
                        <ellipse cx="12" cy="14.6" rx="4.6" ry="3.8" />
                        <ellipse cx="5.6" cy="9.8" rx="1.8" ry="2.3" />
                        <ellipse cx="9.4" cy="6.2" rx="1.8" ry="2.3" />
                        <ellipse cx="14.6" cy="6.2" rx="1.8" ry="2.3" />
                        <ellipse cx="18.4" cy="9.8" rx="1.8" ry="2.3" />
                    </svg>
                    <span
                        className="absolute inset-x-0 top-[60%] text-center font-display font-semibold leading-none tracking-[0.12em] text-wafuu-shu-fg"
                        // 4 文字（時間切れ・入玉宣言）は、掌の幅に収まるよう小さくする。
                        style={{
                            fontSize: `calc(var(--shogi-cell-size, 48px) * ${label.length > 2 ? 0.36 : 0.5})`,
                        }}
                    >
                        {label}
                    </span>
                </div>
            </div>
        </div>
    );
}
