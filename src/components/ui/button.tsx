
import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex max-w-full items-center justify-center gap-2 whitespace-normal break-words text-center leading-tight rounded-2xl text-sm font-black uppercase tracking-wide transition-all active:translate-y-1 ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002] active:shadow-none",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "border-2 border-[#e5e5e5] bg-white text-[#58cc02] shadow-[0_4px_0_#e5e5e5] hover:bg-green-50 active:shadow-none",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "shadow-none hover:bg-green-50 hover:text-[#0B1F3A]",
        link: "text-green-700 shadow-none underline-offset-4 hover:underline",
        // Adding apple-like gradient button style
        apple: "bg-gradient-to-r from-green-500 to-emerald-600 text-white hover:from-green-600 hover:to-emerald-700",
      },
      size: {
        default: "min-h-11 h-auto px-5 py-2",
        sm: "min-h-9 h-auto rounded-xl px-4 py-1.5 text-xs",
        lg: "min-h-12 h-auto rounded-2xl px-8 py-2.5 text-base",
        xl: "min-h-14 h-auto rounded-2xl px-10 py-3 text-lg",
        icon: "h-10 w-10 rounded-xl normal-case",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
