'use client';

import { ForEachComponent } from '@experiment-hub/engine/components/control';
import { mergeContext } from '@experiment-hub/engine/flow';
import { forEachItems } from '@experiment-hub/engine/fields';
import { Context, ContextData } from '@experiment-hub/engine/types';
import { Fragment, useMemo } from 'react';
import { UseFormReturn } from 'react-hook-form';
import { RenderProps } from '../primitives';

type Props = {
  component: ForEachComponent;
  form: UseFormReturn<ContextData>;
  context: Context;
  isLoading: boolean;
  renderChild: (props: RenderProps) => React.ReactNode;
};

export function ForEach({
  component,
  form,
  context,
  isLoading,
  renderChild,
}: Props) {
  const { component: template } = component.props;

  const items = useMemo(
    () => forEachItems(component, context),
    [component, context],
  );

  return (
    <>
      {items.map(({ value, index }) => {
        const itemContext: Context = mergeContext(context, {
          screenData: {
            foreachData: {
              [component.props.id]: { value, index },
            },
          },
        });

        return (
          <Fragment key={`${component.props.id}-${JSON.stringify(value)}`}>
            {renderChild({
              component: template,
              form,
              context: itemContext,
              isLoading,
            })}
          </Fragment>
        );
      })}
    </>
  );
}
