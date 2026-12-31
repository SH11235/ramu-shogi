import type { ReactElement, ReactNode } from "react";
import { type PageFrame, pageFrameClass } from "./pageFrame";

export type { PageContainerWidth } from "./pageFrame";

/** ページ本文の中央寄せコンテナ。幅・左右 padding・縦の section 間隔を一元化する。 */
export function PageContainer({
    children,
    ...frame
}: PageFrame & { children: ReactNode }): ReactElement {
    return <main className={pageFrameClass(frame)}>{children}</main>;
}
