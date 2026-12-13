import { afterEach, describe, expect, it, vi } from 'vitest';
import { getScreenView, startExperiment, traverse } from '@experiment-hub/engine/flow';
import { ExperimentFlow } from '@experiment-hub/engine/types';
import { makeScreen, seedRandom, seq } from '../test-helpers';

describe('leaving a loop clears its current item', () => {
  // start → loop L[a, b] (template screen-item) → screen-after
  const flow: ExperimentFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'L', type: 'loop', props: { type: 'static', values: ['a', 'b'] } },
      makeScreen('screen-item', 'item'),
      makeScreen('screen-after', 'after'),
    ],
    edges: [
      seq('start', 'L'),
      { type: 'loop-template', from: 'L', to: 'screen-item' },
      seq('L', 'screen-after'),
    ],
  };

  it('the screen after the loop has no loop item in context or in its screen key', async () => {
    let step = await startExperiment(flow, 'start');
    expect(getScreenView(step)?.screenKey).toBe('item|L:0');
    step = await traverse(step, {});
    step = await traverse(step, {});

    expect(getScreenView(step)?.slug).toBe('after');
    expect(getScreenView(step)?.screenKey).toBe('after');
    expect(step.context.loopData?.L).toBeUndefined();
  });

  it('an empty loop leaves no item behind either', async () => {
    const empty: ExperimentFlow = {
      ...flow,
      nodes: flow.nodes.map((n) =>
        n.id === 'L' ? { ...n, props: { type: 'static', values: [] } } : n,
      ) as ExperimentFlow['nodes'],
    };
    const step = await startExperiment(empty, 'start');
    expect(getScreenView(step)?.screenKey).toBe('after');
    expect(step.context.loopData?.L).toBeUndefined();
  });
});

describe('leaving a nested loop clears only its own item', () => {
  // start → outer[x, y] → screen-after
  //   outer template: inner[1, 2] (template screen-item) → screen-summary
  const flow: ExperimentFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'outer', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
      { id: 'inner', type: 'loop', props: { type: 'static', values: ['1', '2'] } },
      makeScreen('screen-item', 'item'),
      makeScreen('screen-summary', 'summary'),
      makeScreen('screen-after', 'after'),
    ],
    edges: [
      seq('start', 'outer'),
      { type: 'loop-template', from: 'outer', to: 'inner' },
      { type: 'loop-template', from: 'inner', to: 'screen-item' },
      seq('inner', 'screen-summary'),
      seq('outer', 'screen-after'),
    ],
  };

  it('keeps the outer item and drops the inner one after the inner loop', async () => {
    let step = await startExperiment(flow, 'start');
    expect(getScreenView(step)?.screenKey).toBe('item|outer:0|inner:0');
    step = await traverse(step, {});
    step = await traverse(step, {});

    expect(getScreenView(step)?.slug).toBe('summary');
    expect(getScreenView(step)?.screenKey).toBe('summary|outer:0');
    expect(step.context.loopData?.inner).toBeUndefined();
    expect(step.context.loopData?.outer).toEqual({ value: 'x', index: 0 });

    step = await traverse(step, {});
    expect(getScreenView(step)?.screenKey).toBe('item|outer:1|inner:0');
  });

  it('clears both items after the outer loop', async () => {
    let step = await startExperiment(flow, 'start');
    for (let i = 0; i < 6; i++) step = await traverse(step, {});
    expect(getScreenView(step)?.slug).toBe('after');
    expect(step.context.loopData).toEqual({});
  });
});

describe('randomized options on a screen after a loop', () => {
  afterEach(() => vi.restoreAllMocks());

  const OPTIONS = ['1', '2', '3', '4', '5', '6', '7', '8'].map((v) => ({
    label: v,
    value: v,
  }));

  // start → loop L[a] (template screen-rate) → screen-rate-again
  // Both screen nodes render the same randomized screen.
  const flow: ExperimentFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'L', type: 'loop', props: { type: 'static', values: ['a'] } },
      makeScreen('screen-rate', 'rate'),
      makeScreen('screen-rate-again', 'rate'),
    ],
    edges: [
      seq('start', 'L'),
      { type: 'loop-template', from: 'L', to: 'screen-rate' },
      seq('L', 'screen-rate-again'),
    ],
    screens: [
      {
        slug: 'rate',
        components: [
          {
            componentFamily: 'response',
            template: 'radio',
            props: { dataKey: 'choice', label: 'Choice', options: OPTIONS, randomize: true },
          },
        ],
      },
    ],
  };

  it('are shuffled afresh instead of reusing the in-loop order', async () => {
    seedRandom(7);
    let step = await startExperiment(flow, 'start');
    const inLoop = step.context.screenData?.shuffledOptions?.choice;
    step = await traverse(step, {});
    const after = step.context.screenData?.shuffledOptions?.choice;

    expect(after).toHaveLength(OPTIONS.length);
    expect(after).not.toEqual(inLoop);
  });
});
