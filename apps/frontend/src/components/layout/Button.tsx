'use client';

import { ButtonComponent } from '@experiment-hub/engine/components/layout';
import { builtinMessage } from '@experiment-hub/engine/i18n';
import { resolveValuesInString } from '@experiment-hub/engine/resolve';
import { Context, ContextData } from '@experiment-hub/engine/types';
import { UseFormReturn } from 'react-hook-form';
import { twMerge } from 'tailwind-merge';

type Props = {
  component: ButtonComponent;
  isLoading: boolean;
  context: Context;
  form: UseFormReturn<ContextData>;
};

export function Button({ component, isLoading, context, form }: Props) {
  const text = resolveValuesInString(
    component.props.text || builtinMessage('ui.continue', context.messages),
    context,
  );

  return (
    <div className={twMerge(component.props.alignBottom ? 'mt-auto pt-5' : '')}>
      <button
        type="submit"
        onClick={() => {
          if (component.props.payload) {
            const { dataKey, value } = component.props.payload;
            form.setValue(dataKey, value);
          }
        }}
        disabled={component.props.disabled || isLoading}
        className="bg-background-inverted text-content-inverted hover:bg-background-inverted/80 h-10 w-full cursor-pointer rounded-sm text-sm font-medium tracking-wide uppercase transition-[background-color,opacity,scale] duration-150 ease-out enabled:active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isLoading ? '…' : text}
      </button>
    </div>
  );
}
