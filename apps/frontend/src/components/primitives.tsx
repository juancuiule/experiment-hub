'use client';

import { ScreenComponent } from '@experiment-hub/engine/components';
import { Option } from '@experiment-hub/engine/components/response';
import { resolveValuesInString } from '@experiment-hub/engine/resolve';
import { Context, ContextData } from '@experiment-hub/engine/types';
import { Info } from 'lucide-react';
import { UseFormReturn } from 'react-hook-form';
import { twMerge } from 'tailwind-merge';

export type RenderProps = {
  component: ScreenComponent;
  form: UseFormReturn<ContextData>;
  context: Context;
  isLoading: boolean;
  sharedOptions?: Record<string, Option[]>;
};

export function OptionTooltip({
  text,
  context,
}: {
  text: string;
  context: Context;
}) {
  return <Tooltip>{resolveValuesInString(text, context)}</Tooltip>;
}

export function Tooltip({ children }: { children: React.ReactNode }) {
  return (
    <div className="group/tooltip relative flex w-fit items-center">
      <Info
        className="text-content-secondary size-3.5 cursor-help"
        strokeWidth={1.5}
        absoluteStrokeWidth
      />
      <div
        className={twMerge(
          'absolute bottom-full left-1/2 origin-bottom -translate-x-1/2',
          'group-hover/tooltip:scale-100 group-hover/tooltip:opacity-100',
          'scale-95 opacity-0 transition-[opacity,scale] duration-150 ease-out',
          'pointer-events-none z-50 mb-1 flex w-max max-w-64 flex-col items-center',
        )}
      >
        <div className="bg-content-active text-content-inverted rounded-md px-2 py-1 text-left text-xs whitespace-normal shadow-md">
          {children}
        </div>
        <div
          className="bg-content-active -mt-px h-1.5 w-3"
          style={{ clipPath: 'polygon(50% 100%, 0 0, 100% 0)' }}
        />
      </div>
    </div>
  );
}

// Messages may be author-written `[[key]]` / `{{ }}` strings, so they are
// piped in the field's own context like any other participant-facing text.
export function FieldError({
  message,
  context,
}: {
  message?: string;
  context: Context;
}) {
  if (!message) return null;
  return (
    <p role="alert" aria-live="polite" className="text-error mt-1 text-xs">
      {resolveValuesInString(message, context)}
    </p>
  );
}
