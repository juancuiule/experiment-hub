import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getScreenView,
  startExperiment,
  traverse,
} from '@experiment-hub/engine/flow';
import { validateExperiment } from '@experiment-hub/engine/experiment-validation';
import {
  ComputeNode,
  FormulaInput,
  LoopNode,
} from '@experiment-hub/engine/nodes';
import { ExperimentFlow, FlowStep } from '@experiment-hub/engine/types';
import { makeScreen, seedRandom, seq } from '../test-helpers';

const slugOf = (step: FlowStep) => getScreenView(step)?.slug ?? null;

const outer: LoopNode = {
  id: 'outer',
  type: 'loop',
  props: {
    type: 'static',
    itemKey: 'id',
    values: [
      { id: 'a', pro: ['p1', 'p2', 'p3'] },
      { id: 'b', pro: ['p4', 'p5', 'p6'] },
    ],
  },
};

const dynamicLoop = (
  id: string,
  dataKey: Extract<LoopNode['props'], { type: 'dynamic' }>['dataKey'],
): LoopNode => ({
  id,
  type: 'loop',
  props: { type: 'dynamic', dataKey },
});

const pickScreen = {
  slug: 'pick',
  components: [
    {
      componentFamily: 'response' as const,
      template: 'checkboxes' as const,
      props: {
        dataKey: 'items',
        label: 'Pick',
        options: ['1', '2', '3'].map((v) => ({ label: v, value: v })),
      },
    },
  ],
};

const itemScreen = { slug: 'item', components: [] };
const afterScreen = { slug: 'after', components: [] };

// outer[a, b] → after
//   template: <chain> → inner (dynamic) → item
function flowWith(
  chain: ExperimentFlow['nodes'],
  inner: LoopNode,
  screens: ExperimentFlow['screens'],
): ExperimentFlow {
  const templateChain = [...chain, inner];
  return {
    nodes: [
      { id: 'start', type: 'start' },
      outer,
      ...templateChain,
      makeScreen('item'),
      makeScreen('after'),
      { id: 'end', type: 'end' },
    ],
    edges: [
      seq('start', 'outer'),
      { type: 'loop-template', from: 'outer', to: templateChain[0].id },
      ...templateChain.slice(1).map((n, i) => seq(templateChain[i].id, n.id)),
      { type: 'loop-template', from: inner.id, to: 'item' },
      seq('outer', 'after'),
      seq('after', 'end'),
    ],
    screens: [...(screens ?? []), itemScreen, afterScreen],
  };
}

const sample = (input: FormulaInput, n: number): ComputeNode => ({
  id: 'c',
  type: 'compute',
  props: {
    name: 'c',
    computations: [
      {
        outputKey: 'sampled',
        formula: { type: 'sample', input, n },
      },
    ],
  },
});

describe('a loop over data written earlier in the same iteration', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a dynamic loop dataKey with a nested {{ }} token validates and runs', async () => {
    const flow = flowWith(
      [makeScreen('pick')],
      dynamicLoop('inner', '$$outer.{{@outer.value.id}}.pick.items'),
      [pickScreen],
    );
    expect(validateExperiment(flow)).toEqual([]);

    let step = await startExperiment(flow, 'start');
    expect(slugOf(step)).toBe('pick');
    step = await traverse(step, { items: ['1', '2'] });
    expect(slugOf(step)).toBe('item');
    expect(step.context.loopData?.inner?.value).toBe('1');
    step = await traverse(step, {});
    expect(step.context.loopData?.inner?.value).toBe('2');
    step = await traverse(step, {});
    expect(slugOf(step)).toBe('pick');
    expect(step.context.loopData?.outer?.value).toMatchObject({ id: 'b' });
  });

  it('a sample input with a nested {{ }} token validates and runs', async () => {
    seedRandom();
    const flow = flowWith(
      [makeScreen('pick'), sample('$$outer.{{@outer.value.id}}.pick.items', 1)],
      dynamicLoop('inner', '$$outer.{{@outer.value.id}}.c.sampled'),
      [pickScreen],
    );
    expect(validateExperiment(flow)).toEqual([]);

    let step = await startExperiment(flow, 'start');
    step = await traverse(step, { items: ['2', '3'] });
    expect(slugOf(step)).toBe('item');
    const sampled = step.context.data?.outer?.a?.c?.sampled;
    expect(sampled).toHaveLength(1);
    expect(['2', '3']).toContain(sampled[0]);
    expect(step.context.loopData?.inner?.value).toBe(sampled[0]);
  });

  it('a nested token whose inner reference is out of scope is still reported', () => {
    const flow = flowWith(
      [makeScreen('pick')],
      dynamicLoop('inner', '$$outer.{{@nope.value.id}}.pick.items'),
      [pickScreen],
    );
    expect(validateExperiment(flow).map((e) => e.code)).toContain(
      'invalid-reference',
    );
  });

  it('a loop dataKey that is not a reference is still reported', () => {
    const flow = flowWith(
      [makeScreen('pick')],
      dynamicLoop('inner', 'outer.{{@outer.value.id}}.pick.items' as never),
      [pickScreen],
    );
    expect(validateExperiment(flow).map((e) => e.code)).toContain(
      'unavailable-reference',
    );
  });
});

describe('a loop or formula reading the current loop item through @', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a dynamic loop over @outer.value.pro validates and runs', async () => {
    const inner: LoopNode = {
      id: 'inner',
      type: 'loop',
      props: { type: 'dynamic', dataKey: '@outer.value.pro' },
    };
    const flow = flowWith([], inner, []);
    expect(validateExperiment(flow)).toEqual([]);

    const step = await startExperiment(flow, 'start');
    expect(slugOf(step)).toBe('item');
    expect(step.context.loopData?.inner?.value).toBe('p1');
  });

  it('a sample over @outer.value.pro validates and runs', async () => {
    seedRandom();
    const c: ComputeNode = {
      id: 'c',
      type: 'compute',
      props: {
        name: 'c',
        computations: [
          {
            outputKey: 'sampled',
            formula: { type: 'sample', input: '@outer.value.pro', n: 2 },
          },
        ],
      },
    };
    const flow = flowWith(
      [c],
      dynamicLoop('inner', '$$outer.{{@outer.value.id}}.c.sampled'),
      [],
    );
    expect(validateExperiment(flow)).toEqual([]);

    const step = await startExperiment(flow, 'start');
    expect(slugOf(step)).toBe('item');
    const sampled = step.context.data?.outer?.a?.c?.sampled;
    expect(sampled).toHaveLength(2);
    sampled.forEach((p: string) => expect(['p1', 'p2', 'p3']).toContain(p));
    expect(step.context.loopData?.inner?.value).toBe(sampled[0]);
  });
});
