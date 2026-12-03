import { Button } from "@shogi/ui/components/button";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { PageContainer } from "./PageContainer";
import { PageHeader } from "./PageHeader";
import { PAGE_TITLE_CLASS } from "./PageHeading";

interface NotFoundPageProps {
    title?: string;
    destination?: { to: "/games" | "/public/games" | "/online"; label: string };
    /** パンくずで、トップと現在地のあいだに置く画面。 */
    parent?: { to: "/online"; label: string };
    /** 見つからない理由の説明。省略時は URL の変更か削除を挙げる。 */
    description?: string;
    /** ヘッダーの右側。ほかの画面と同じナビを出す画面が渡す。 */
    headerRight?: ReactNode;
}

export function NotFoundPage({
    title = "ページが見つかりません",
    destination,
    parent,
    description = "URL が変わったか、削除された可能性があります。",
    headerRight,
}: NotFoundPageProps) {
    useEffect(() => {
        const meta = document.createElement("meta");
        meta.name = "robots";
        meta.content = "noindex";
        document.head.appendChild(meta);
        return () => meta.remove();
    }, []);

    return (
        <>
            <PageHeader
                items={[
                    { label: "ラム将棋", to: "/" },
                    ...(parent ? [parent] : []),
                    { label: title },
                ]}
                right={headerRight}
            />
            <PageContainer width="form">
                <h1 className={PAGE_TITLE_CLASS}>{title}</h1>
                <p>{description}</p>
                <div className="flex flex-wrap gap-2">
                    {destination && (
                        <Button asChild>
                            <Link to={destination.to}>{destination.label}</Link>
                        </Button>
                    )}
                    {!destination && (
                        <>
                            <Button asChild>
                                <Link to="/play">AI対局</Link>
                            </Button>
                            <Button asChild variant="outline">
                                <Link to="/rshogi-viewer" search={{}}>
                                    観戦
                                </Link>
                            </Button>
                            <Button asChild variant="outline">
                                <Link to="/">トップ</Link>
                            </Button>
                        </>
                    )}
                </div>
            </PageContainer>
        </>
    );
}
