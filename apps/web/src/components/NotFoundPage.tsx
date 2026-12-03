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
    secondaryDestination?: { to: "/online/create"; label: string };
    parent?: { to: "/online"; label: string };
    description?: ReactNode;
    note?: ReactNode;
    headerRight?: ReactNode;
}

export function NotFoundPage({
    title = "ページが見つかりません",
    destination,
    secondaryDestination,
    parent,
    description = <p>URL が変わったか、削除された可能性があります。</p>,
    note,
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
                    // 狭い幅で長い現在地が切れないよう、そこでは上の画面までにして現在地は見出しに任せる
                    { label: title, hideOnMobile: parent !== undefined },
                ]}
                right={headerRight}
            />
            <PageContainer width="form">
                <h1 className={PAGE_TITLE_CLASS}>{title}</h1>
                <div className="flex flex-col gap-2">{description}</div>
                <div className="flex flex-wrap gap-2">
                    {destination && (
                        <Button asChild>
                            <Link to={destination.to}>{destination.label}</Link>
                        </Button>
                    )}
                    {secondaryDestination && (
                        <Button asChild variant="outline">
                            <Link to={secondaryDestination.to}>{secondaryDestination.label}</Link>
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
                {note}
            </PageContainer>
        </>
    );
}
