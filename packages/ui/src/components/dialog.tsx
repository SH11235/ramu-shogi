import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@shogi/design-system";
import type { ComponentPropsWithoutRef, ComponentRef, CSSProperties, ReactElement } from "react";
import { forwardRef } from "react";
import { SECTION_TITLE_CLASS } from "./heading-styles";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

const DialogOverlay = forwardRef<
    ComponentRef<typeof DialogPrimitive.Overlay>,
    ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(function DialogOverlay({ className, style, ...props }, ref): ReactElement {
    return (
        <DialogPrimitive.Overlay
            style={style}
            className={cn(
                "fixed inset-0 z-overlay bg-overlay backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:motion-reduce:animate-none data-[state=closed]:animate-out data-[state=closed]:motion-reduce:animate-none data-[state=closed]:fade-out data-[state=open]:fade-in",
                className,
            )}
            ref={ref}
            {...props}
        />
    );
});

export const DialogContent = forwardRef<
    ComponentRef<typeof DialogPrimitive.Content>,
    ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
        overlayClassName?: string;
        overlayStyle?: CSSProperties;
        /**
         * 中に `DialogDescription` を置くときに true にする。説明がダイアログに関連付けられ
         * （`aria-describedby`）、読み上げの対象になる。省略時は、これまでどおり関連付けない。
         */
        hasDescription?: boolean;
    }
>(function DialogContent(
    { className, children, overlayClassName, overlayStyle, style, hasDescription, ...props },
    ref,
): ReactElement {
    return (
        <DialogPortal>
            <DialogOverlay className={overlayClassName} style={overlayStyle} />
            <DialogPrimitive.Content
                // 説明があるときは指定しない（Radix が、説明の要素の ID を関連付ける）。
                {...(hasDescription ? {} : { "aria-describedby": undefined })}
                style={style}
                className={cn(
                    "fixed left-1/2 top-1/2 z-modal w-[min(960px,calc(100%-24px))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-border bg-card p-6 text-wafuu-sumi shadow-modal max-h-[85vh] gap-4 has-[[data-dialog-body]]:flex has-[[data-dialog-body]]:flex-col has-[[data-dialog-body]]:overflow-hidden [&_[data-dialog-body]]:-m-1 duration-200 data-[state=open]:animate-in data-[state=open]:motion-reduce:animate-none data-[state=closed]:animate-out data-[state=closed]:motion-reduce:animate-none data-[state=closed]:fade-out data-[state=open]:fade-in data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
                    className,
                )}
                ref={ref}
                {...props}
            >
                {children}
            </DialogPrimitive.Content>
        </DialogPortal>
    );
});

export function DialogHeader({
    className,
    ...props
}: React.HTMLAttributes<HTMLDivElement>): ReactElement {
    return (
        <div
            className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}
            {...props}
        />
    );
}

/**
 * ダイアログの中の段。見出しと決定の行の間に置くと、箱を縦の 3 段にし、この段だけを縦に送る
 * （中身が増えても、見出しと決定の行はいつも見える）。間に `form` などを挟むときは `contents` を付ける。
 */
export function DialogBody({
    className,
    ...props
}: React.ComponentPropsWithRef<"div">): ReactElement {
    return (
        <div
            data-dialog-body=""
            className={cn(
                // relative が無いと、中の sr-only などの絶対配置の要素が箱の外へ抜け、外側の箱まで送れてしまう。
                // 送る箱は端で切れるので、入力欄のフォーカスの枠の分を内側に取る。その分は DialogContent が外側の余白で打ち消す。
                "relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-1",
                className,
            )}
            {...props}
        />
    );
}

export function DialogFooter({
    className,
    ...props
}: React.HTMLAttributes<HTMLDivElement>): ReactElement {
    return (
        <div
            className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
            {...props}
        />
    );
}

export const DialogTitle = forwardRef<
    ComponentRef<typeof DialogPrimitive.Title>,
    ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function DialogTitle({ className, ...props }, ref): ReactElement {
    return (
        <DialogPrimitive.Title
            className={cn(SECTION_TITLE_CLASS, className)}
            ref={ref}
            {...props}
        />
    );
});

export const DialogDescription = forwardRef<
    ComponentRef<typeof DialogPrimitive.Description>,
    ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function DialogDescription({ className, ...props }, ref): ReactElement {
    return (
        <DialogPrimitive.Description
            className={cn("text-sm text-wafuu-sumi-light", className)}
            ref={ref}
            {...props}
        />
    );
});
