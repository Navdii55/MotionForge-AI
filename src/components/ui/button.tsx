import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/src/utils/cn';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-md text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF642E] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--mf-bg)] disabled:pointer-events-none disabled:opacity-45 cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'bg-[#FF642E] text-white hover:bg-[#E8521E]',
        secondary:
          'bg-[var(--mf-surface-elevated)] text-[var(--mf-text)] border border-[var(--mf-border)] hover:border-[var(--mf-border-strong)] hover:bg-[var(--mf-surface)]',
        ghost: 'text-[var(--mf-text-muted)] hover:text-[var(--mf-text)] hover:bg-[var(--mf-surface)]',
        danger: 'bg-[#D93829] text-white hover:bg-[#B82D20]',
        tracking: 'bg-[#B9F568] text-[#181818] hover:bg-[#A6E554] font-semibold',
      },
      size: {
        sm: 'h-7 px-2.5 text-xs',
        md: 'h-8 px-3.5 text-xs',
        lg: 'h-9 px-4 text-sm',
        icon: 'h-8 w-8 p-0',
        'icon-sm': 'h-7 w-7 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
