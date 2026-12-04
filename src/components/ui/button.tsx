import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md t-body font-medium transition-[color,background-color,border-color] duration-fast ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Filled accent: at most one per view.
        primary: "bg-primary text-primary-foreground hover:bg-primary/85 active:bg-primary/75",
        // Outlined: surface fill with a border that brightens on hover.
        secondary:
          "border border-border bg-surface text-foreground hover:border-selected-border hover:bg-hover active:bg-selected",
        // Text only.
        quiet: "text-muted-foreground hover:bg-hover hover:text-foreground active:bg-selected",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/80",
      },
      size: {
        default: "h-9 px-4 max-md:h-touch",
        sm: "h-8 px-3 max-md:h-touch",
        lg: "h-touch px-6",
        icon: "size-9 max-md:size-touch",
        "icon-sm": "size-8 max-md:size-touch",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  },
)
Button.displayName = "Button"

export { Button, buttonVariants }
