import { Slot } from "@radix-ui/react-slot";
import { cn } from "@shogi/design-system";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import type { ButtonHTMLAttributes, ReactElement } from "react";
import { forwardRef } from "react";

const buttonVariants = cva(
    "inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
    {
        variants: {
            variant: {
                // ホバーで地を薄くすると白文字が 4.5:1 を割るので、暗くして示す
                default:
                    "bg-primary text-primary-foreground shadow hover:brightness-95 disabled:opacity-100 disabled:bg-primary-disabled disabled:text-primary-disabled-foreground disabled:shadow-none disabled:ring-1 disabled:ring-inset disabled:ring-primary-disabled-border",
                secondary: "bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80",
                outline:
                    "border border-input bg-background hover:bg-muted/50 hover:text-wafuu-sumi",
                ghost: "text-wafuu-sumi hover:bg-muted/60",
                destructive:
                    "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
            },
            size: {
                default: "h-10 px-4 py-2",
                sm: "h-9 rounded-md px-3",
                lg: "h-11 rounded-md px-8",
                icon: "h-10 w-10",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "default",
        },
    },
);

interface ButtonProps
    extends ButtonHTMLAttributes<HTMLButtonElement>,
        VariantProps<typeof buttonVariants> {
    asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
    { className, variant, size, asChild = false, ...props },
    ref,
): ReactElement {
    const Component = asChild ? Slot : "button";
    return (
        <Component
            className={cn(buttonVariants({ variant, size }), className)}
            ref={ref}
            {...props}
        />
    );
});

export { buttonVariants };
