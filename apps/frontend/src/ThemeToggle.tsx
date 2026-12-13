'use client';

import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { twMerge } from 'tailwind-merge';

const iconMotion =
  'absolute size-4 transition-[opacity,scale,filter] duration-300 ease-[cubic-bezier(0.2,0,0,1)]';

// Icon state comes from the `.dark` class next-themes sets before paint, not
// from resolvedTheme, which is undefined during SSR and would mismatch on
// hydration.
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <button
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      className={twMerge(
        'text-content-secondary hover:text-content-primary hover:bg-content-primary/20 relative flex size-8 items-center justify-center rounded-sm',
        'transition-[color,background-color,scale] duration-150 ease-out active:scale-[0.96]',
      )}
      aria-label="Toggle dark mode"
    >
      <Moon
        className={twMerge(
          iconMotion,
          'blur-none scale-100 opacity-100',
          'dark:scale-[0.25] dark:opacity-0 dark:blur-[4px]',
        )}
      />
      <Sun
        className={twMerge(
          iconMotion,
          'scale-[0.25] opacity-0 blur-[4px]',
          'dark:blur-none dark:scale-100 dark:opacity-100',
        )}
      />
    </button>
  );
}
