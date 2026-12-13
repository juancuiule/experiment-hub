import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getScreenView,
  isEnded,
  startExperiment,
  traverse,
} from '@experiment-hub/engine/flow';
import {
  ContextData,
  ExperimentFlow,
  FlowStep,
} from '@experiment-hub/engine/types';
import { makeScreen, seedRandom, seq } from '../test-helpers';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

type Shown = { slug: string; items: Record<string, unknown> };

// Submits every screen until the run ends, noting each screen with the loop
// items it was shown under.
async function runToEnd(
  flow: ExperimentFlow,
  answer: (shown: Shown) => ContextData = () => ({}),
  beforeSubmit: (shown: Shown) => void = () => {},
): Promise<{ step: FlowStep; shown: Shown[] }> {
  let step = await startExperiment(flow, 'start');
  const shown: Shown[] = [];
  while (!isEnded(step)) {
    const items = Object.fromEntries(
      Object.entries(step.context.loopData ?? {}).map(([id, item]) => [
        id,
        item.value,
      ]),
    );
    const current = { slug: getScreenView(step)!.slug, items };
    shown.push(current);
    beforeSubmit(current);
    step = await traverse(step, answer(current));
  }
  return { step, shown };
}

const fork = (id: string) => ({
  id,
  type: 'fork' as const,
  props: {
    name: id,
    forks: [
      { id: 'x', name: 'X', weight: 1 },
      { id: 'y', name: 'Y', weight: 1 },
    ],
  },
});

const forkArms = (id: string): ExperimentFlow['edges'] => [
  { type: 'fork-edge', from: `${id}.x`, to: 'screen-x' },
  { type: 'fork-edge', from: `${id}.y`, to: 'screen-y' },
];

describe('records made inside a loop are kept per iteration', () => {
  it('keeps each iteration’s fork assignment', async () => {
    // start → L[a, b] (template F: x → screen-x, y → screen-y)
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'L',
          type: 'loop',
          props: { type: 'static', values: ['a', 'b'] },
        },
        fork('F'),
        makeScreen('screen-x', 'x'),
        makeScreen('screen-y', 'y'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'F' },
        ...forkArms('F'),
      ],
    };
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.99);

    const { step, shown } = await runToEnd(flow);

    expect(shown.map((s) => s.slug)).toEqual(['x', 'y']);
    expect(step.context.loops?.L?.iterations).toEqual({
      a: { forks: { F: 'x' } },
      b: { forks: { F: 'y' } },
    });
    // The top-level read still holds the latest assignment.
    expect(step.context.forks?.F).toBe('y');
  });

  it('keeps each iteration’s branch decision', async () => {
    // start → L[a, b] (template screen-q → B: hi → screen-hi, default → screen-lo)
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'L',
          type: 'loop',
          props: { type: 'static', values: ['a', 'b'] },
        },
        makeScreen('screen-q', 'q'),
        {
          id: 'B',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'hi',
                name: 'Hi',
                config: {
                  type: 'simple',
                  operator: 'gte',
                  dataKey: '$$L.{{@L.value}}.q.n',
                  value: 5,
                },
              },
            ],
          },
        },
        makeScreen('screen-hi', 'hi'),
        makeScreen('screen-lo', 'lo'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'screen-q' },
        seq('screen-q', 'B'),
        { type: 'branch-condition', from: 'B.hi', to: 'screen-hi' },
        { type: 'branch-default', from: 'B', to: 'screen-lo' },
      ],
    };

    const { step, shown } = await runToEnd(flow, ({ slug, items }) =>
      slug === 'q' ? { n: items.L === 'a' ? 7 : 1 } : {},
    );

    expect(shown.map((s) => s.slug)).toEqual(['q', 'hi', 'q', 'lo']);
    expect(step.context.loops?.L?.iterations).toEqual({
      a: { branches: { B: 'hi' } },
      b: { branches: { B: 'default' } },
    });
    expect(step.context.branches?.B).toBe('default');
  });

  it('keeps each iteration’s randomized path order', async () => {
    // start → L[a, b, c] (template P randomized: s1, s2, s3)
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'L',
          type: 'loop',
          props: { type: 'static', values: ['a', 'b', 'c'] },
        },
        { id: 'P', type: 'path', props: { name: 'P', randomized: true } },
        makeScreen('s1', 's1'),
        makeScreen('s2', 's2'),
        makeScreen('s3', 's3'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'P' },
        { type: 'path-contains', from: 'P', to: 's1', order: 0 },
        { type: 'path-contains', from: 'P', to: 's2', order: 1 },
        { type: 'path-contains', from: 'P', to: 's3', order: 2 },
      ],
    };
    seedRandom(7);

    const { step, shown } = await runToEnd(flow);

    const shownIn = (iter: string) =>
      shown.filter((s) => s.items.L === iter).map((s) => s.slug);
    expect(shownIn('a'), 'iterations show different orders').not.toEqual(
      shownIn('c'),
    );
    const iterations = step.context.loops?.L?.iterations;
    for (const iter of ['a', 'b', 'c']) {
      expect(iterations?.[iter]?.paths?.P?.order).toEqual(shownIn(iter));
    }
    expect(step.context.paths?.P?.order).toEqual(shownIn('c'));
  });

  it('keeps each outer iteration’s randomized inner loop order', async () => {
    // start → outer[d1, d2] (template inner randomized [p, q, r] → screen-arg)
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'outer',
          type: 'loop',
          props: { type: 'static', values: ['d1', 'd2'] },
        },
        {
          id: 'inner',
          type: 'loop',
          props: { type: 'static', values: ['p', 'q', 'r'], randomized: true },
        },
        makeScreen('screen-arg', 'arg'),
      ],
      edges: [
        seq('start', 'outer'),
        { type: 'loop-template', from: 'outer', to: 'inner' },
        { type: 'loop-template', from: 'inner', to: 'screen-arg' },
      ],
    };
    seedRandom(3);

    const { step, shown } = await runToEnd(flow);

    const argsIn = (d: string) =>
      shown.filter((s) => s.items.outer === d).map((s) => s.items.inner);
    expect(argsIn('d1'), 'iterations show different orders').not.toEqual(
      argsIn('d2'),
    );
    const iterations = step.context.loops?.outer?.iterations;
    expect(iterations?.d1?.loops?.inner?.order).toEqual(argsIn('d1'));
    expect(iterations?.d2?.loops?.inner?.order).toEqual(argsIn('d2'));
    expect(iterations?.d1?.loops?.inner?.values).toEqual(argsIn('d1'));
    expect(step.context.loops?.inner?.order).toEqual(argsIn('d2'));
  });

  it('keeps the time each iteration passed a checkpoint', async () => {
    // start → L[a, b] (template screen-item → CP "item-done")
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'L',
          type: 'loop',
          props: { type: 'static', values: ['a', 'b'] },
        },
        makeScreen('screen-item', 'item'),
        { id: 'CP', type: 'checkpoint', props: { name: 'item-done' } },
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'screen-item' },
        seq('screen-item', 'CP'),
      ],
    };
    const at = {
      a: '2026-03-01T10:00:00.000Z',
      b: '2026-03-01T10:05:00.000Z',
    };
    vi.useFakeTimers({ toFake: ['Date'] });

    const { step } = await runToEnd(flow, undefined, ({ items }) =>
      vi.setSystemTime(new Date(at[items.L as 'a' | 'b'])),
    );

    expect(step.context.loops?.L?.iterations).toEqual({
      a: { checkpoints: { 'item-done': at.a } },
      b: { checkpoints: { 'item-done': at.b } },
    });
    expect(step.context.checkpoints?.['item-done']).toBe(at.b);
  });

  it('nests records under every enclosing iteration', async () => {
    // start → outer[o1, o2] (template inner[i1, i2] (template F))
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'outer',
          type: 'loop',
          props: { type: 'static', values: ['o1', 'o2'] },
        },
        {
          id: 'inner',
          type: 'loop',
          props: { type: 'static', values: ['i1', 'i2'] },
        },
        fork('F'),
        makeScreen('screen-x', 'x'),
        makeScreen('screen-y', 'y'),
      ],
      edges: [
        seq('start', 'outer'),
        { type: 'loop-template', from: 'outer', to: 'inner' },
        { type: 'loop-template', from: 'inner', to: 'F' },
        ...forkArms('F'),
      ],
    };
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.99)
      .mockReturnValueOnce(0.99)
      .mockReturnValueOnce(0);

    const { step, shown } = await runToEnd(flow);

    expect(shown.map((s) => s.slug)).toEqual(['x', 'y', 'y', 'x']);
    const inner = (o: string) =>
      step.context.loops?.outer?.iterations?.[o]?.loops?.inner;
    expect(inner('o1')?.iterations).toEqual({
      i1: { forks: { F: 'x' } },
      i2: { forks: { F: 'y' } },
    });
    expect(inner('o2')?.iterations).toEqual({
      i1: { forks: { F: 'y' } },
      i2: { forks: { F: 'x' } },
    });
    expect(step.context.forks?.F).toBe('x');
  });

  it('records through a path inside the iteration under that iteration', async () => {
    // start → L[a, b] (template P: screen-s0, F)
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'L',
          type: 'loop',
          props: { type: 'static', values: ['a', 'b'] },
        },
        { id: 'P', type: 'path', props: { name: 'P' } },
        makeScreen('screen-s0', 's0'),
        fork('F'),
        makeScreen('screen-x', 'x'),
        makeScreen('screen-y', 'y'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'P' },
        { type: 'path-contains', from: 'P', to: 'screen-s0', order: 0 },
        { type: 'path-contains', from: 'P', to: 'F', order: 1 },
        ...forkArms('F'),
      ],
    };
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0);

    const { step } = await runToEnd(flow);

    expect(step.context.loops?.L?.iterations).toEqual({
      a: { paths: { P: { order: ['screen-s0', 'F'] } }, forks: { F: 'y' } },
      b: { paths: { P: { order: ['screen-s0', 'F'] } }, forks: { F: 'x' } },
    });
  });
});

describe('records outside loops keep their shape', () => {
  it('a loop whose iterations record nothing has no iterations entry', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'L',
          type: 'loop',
          props: { type: 'static', values: ['a', 'b'] },
        },
        makeScreen('screen-item', 'item'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'screen-item' },
      ],
    };

    const { step } = await runToEnd(flow);

    expect(step.context.loops).toEqual({
      L: { order: ['a', 'b'], values: ['a', 'b'] },
    });
  });

  it('a fork outside any loop records only at the top level', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        fork('F'),
        makeScreen('screen-x', 'x'),
        makeScreen('screen-y', 'y'),
      ],
      edges: [seq('start', 'F'), ...forkArms('F')],
    };
    vi.spyOn(Math, 'random').mockReturnValueOnce(0);

    const { step } = await runToEnd(flow);

    expect(step.context.forks).toEqual({ F: 'x' });
    expect(step.context.loops).toBeUndefined();
  });
});
