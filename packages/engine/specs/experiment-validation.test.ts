import { validateExperiment } from '@experiment-hub/engine/experiment-validation';
import { ExperimentFlow } from '@experiment-hub/engine/types';
import { describe, expect, it } from 'vitest';
import { makeScreen, seq } from './test-helpers';

const start = { id: 'start', type: 'start' as const };
const end = { id: 'end', type: 'end' as const };

function codes(flow: ExperimentFlow) {
  return validateExperiment(flow).map((e) => e.code);
}

function messages(flow: ExperimentFlow) {
  return validateExperiment(flow).map((e) => e.message);
}

function categories(flow: ExperimentFlow) {
  return validateExperiment(flow).map((e) => e.category);
}

// Minimal valid flow used as a baseline across tests
const minimalFlow: ExperimentFlow = {
  nodes: [start, makeScreen('s1', 'welcome'), end],
  edges: [seq('start', 's1'), seq('s1', 'end')],
  screens: [
    {
      slug: 'welcome',
      components: [
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Go' },
        },
      ],
    },
  ],
};

describe('error categories', () => {
  it('assigns explicit categories to validation errors', () => {
    const missingStartFlow: ExperimentFlow = {
      nodes: [makeScreen('s1', 'welcome'), end],
      edges: [],
      screens: [],
    };
    expect(categories(missingStartFlow)).toContain('node');

    const missingEdgeFlow: ExperimentFlow = {
      nodes: [start],
      edges: [],
    };
    expect(categories(missingEdgeFlow)).toContain('edge');

    const missingScreenFlow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [seq('start', 's1')],
      screens: [],
    };
    expect(categories(missingScreenFlow)).toContain('screen');

    const branchFlow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$q.answer',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s2', 'fallback'),
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'b'),
        { type: 'branch-default', from: 'b', to: 's2' },
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: '?' },
            },
          ],
        },
        { slug: 'fallback', components: [] },
      ],
    };
    expect(categories(branchFlow)).toContain('branch');

    const referenceFlow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [seq('start', 's1')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content: '{{$$missing.value}}' },
            },
          ],
        },
      ],
    };
    expect(categories(referenceFlow)).toContain('reference');
  });
});

describe('node identity', () => {
  it('passes a valid minimal flow', () => {
    expect(validateExperiment(minimalFlow)).toEqual([]);
  });

  it('reports duplicate-node-id', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'a'), makeScreen('s1', 'b'), end],
      edges: [],
    };
    expect(codes(flow)).toContain('duplicate-node-id');
  });

  it('reports missing-start', () => {
    const flow: ExperimentFlow = {
      nodes: [makeScreen('s1', 'welcome')],
      edges: [],
      screens: [],
    };
    expect(codes(flow)).toContain('missing-start');
  });

  it('reports missing-end when there is no end node', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [seq('start', 's1')],
      screens: [{ slug: 'welcome', components: [] }],
    };
    expect(codes(flow)).toContain('missing-end');
  });

  it('accepts multiple start nodes (valid multi-entry-point design)', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { ...start, id: 'start2' },
        makeScreen('s1', 'welcome'),
        makeScreen('s2', 'other'),
      ],
      edges: [seq('start', 's1'), seq('start2', 's2')],
      screens: [
        { slug: 'welcome', components: [] },
        { slug: 'other', components: [] },
      ],
    };
    expect(codes(flow)).not.toContain('multiple-start');
    expect(codes(flow)).not.toContain('missing-start');
  });
});

describe('edge endpoints', () => {
  it('reports unknown source node', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [{ type: 'sequential', from: 'ghost', to: 's1' }],
      screens: [{ slug: 'welcome', components: [] }],
    };
    expect(codes(flow)).toContain('unknown-node');
    expect(messages(flow).some((m) => m.includes('"ghost"'))).toBe(true);
  });

  it('reports unknown target node', () => {
    const flow: ExperimentFlow = {
      nodes: [start],
      edges: [seq('start', 'ghost')],
    };
    expect(codes(flow)).toContain('unknown-node');
    expect(messages(flow).some((m) => m.includes('"ghost"'))).toBe(true);
  });

  it('reports unknown-node when dot-segment from node id does not exist', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'q')],
      edges: [
        seq('start', 's1'),
        { type: 'branch-condition', from: 'ghost.cond', to: 's1' },
      ],
      screens: [{ slug: 'q', components: [] }],
    };
    expect(codes(flow)).toContain('unknown-node');
    expect(messages(flow).some((m) => m.includes('"ghost"'))).toBe(true);
  });
});

describe('start node wiring', () => {
  it('reports missing-edge when start has no sequential outgoing edge', () => {
    const flow: ExperimentFlow = {
      nodes: [start],
      edges: [],
    };
    expect(codes(flow)).toContain('missing-edge');
  });
});

describe('checkpoint wiring', () => {
  it('passes when checkpoint has no sequential edge (valid terminal)', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'welcome'),
        { id: 'cp', type: 'checkpoint', props: { name: 'done' } },
      ],
      edges: [seq('start', 's1'), seq('s1', 'cp')],
      screens: [{ slug: 'welcome', components: [] }],
    };
    expect(codes(flow)).not.toContain('ambiguous-edge');
  });

  it('reports ambiguous-edge when checkpoint has more than one sequential outgoing edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'cp', type: 'checkpoint', props: { name: 'done' } },
        makeScreen('s1', 'a'),
        makeScreen('s2', 'b'),
      ],
      edges: [seq('start', 'cp'), seq('cp', 's1'), seq('cp', 's2')],
      screens: [
        { slug: 'a', components: [] },
        { slug: 'b', components: [] },
      ],
    };
    expect(codes(flow)).toContain('ambiguous-edge');
  });
});

describe('branch wiring', () => {
  it('passes a fully wired branch', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'Test',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$q.answer',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s1', 'q'),
        makeScreen('s-yes', 'yes-screen'),
        makeScreen('s-no', 'no-screen'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'b'),
        { type: 'branch-condition', from: 'b.yes', to: 's-yes' },
        { type: 'branch-default', from: 'b', to: 's-no' },
        seq('s-yes', 'end'),
        seq('s-no', 'end'),
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: '?' },
            },
          ],
        },
        { slug: 'yes-screen', components: [] },
        { slug: 'no-screen', components: [] },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports missing-edge when branch has no branch-default edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$s1.v',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s1', 'q'),
        makeScreen('s-yes', 'yes'),
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'b'),
        { type: 'branch-condition', from: 'b.yes', to: 's-yes' },
        // no branch-default
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'v', label: '?' },
            },
          ],
        },
        { slug: 'yes', components: [] },
      ],
    };
    expect(codes(flow)).toContain('missing-edge');
  });

  it('reports unrouted-branch when a branch condition has no branch-condition edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$s1.v',
                  value: 'y',
                },
              },
              {
                id: 'maybe',
                name: 'Maybe',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$s1.v',
                  value: 'm',
                },
              },
            ],
          },
        },
        makeScreen('s1', 'q'),
        makeScreen('s-yes', 'yes'),
        makeScreen('s-no', 'no'),
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'b'),
        { type: 'branch-condition', from: 'b.yes', to: 's-yes' },
        // "maybe" has no branch-condition edge
        { type: 'branch-default', from: 'b', to: 's-no' },
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'v', label: '?' },
            },
          ],
        },
        { slug: 'yes', components: [] },
        { slug: 'no', components: [] },
      ],
    };
    expect(codes(flow)).toContain('unrouted-branch');
    expect(messages(flow).some((m) => m.includes('"maybe"'))).toBe(true);
  });

  it('reports empty-branch when branch has no branches defined', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'b', type: 'branch', props: { name: 'B', branches: [] } },
        end,
      ],
      edges: [],
      screens: [],
    };
    expect(codes(flow)).toContain('empty-branch');
  });

  it('reports duplicate-branch-id when two branches share the same id', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'cond',
                name: 'First',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$s.v',
                  value: 'y',
                },
              },
              {
                id: 'cond',
                name: 'Second',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$s.v',
                  value: 'n',
                },
              },
            ],
          },
        },
        end,
      ],
      edges: [],
      screens: [],
    };
    expect(codes(flow)).toContain('duplicate-branch-id');
  });

  it('reports condition-empty when a branch condition is an empty and/or', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              { id: 'cond', name: 'Cond', config: { type: 'and', conditions: [] } },
            ],
          },
        },
        end,
      ],
      edges: [],
      screens: [],
    };
    expect(codes(flow)).toContain('condition-empty');
  });

  it('reports invalid-edge when branch-condition references a non-existent branch id', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$s1.v',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s1', 'q'),
        makeScreen('s-yes', 'yes'),
        makeScreen('s-no', 'no'),
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'b'),
        { type: 'branch-condition', from: 'b.yes', to: 's-yes' },
        { type: 'branch-condition', from: 'b.ghost', to: 's-no' }, // "ghost" doesn't exist
        { type: 'branch-default', from: 'b', to: 's-no' },
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'v', label: '?' },
            },
          ],
        },
        { slug: 'yes', components: [] },
        { slug: 'no', components: [] },
      ],
    };
    expect(codes(flow)).toContain('invalid-edge');
    expect(messages(flow).some((m) => m.includes('"ghost"'))).toBe(true);
  });
});

describe('fork wiring', () => {
  it('reports missing-edge when a fork id has no fork-edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'f',
          type: 'fork',
          props: {
            name: 'Variant fork',
            forks: [
              { id: 'a', name: 'A' },
              { id: 'b', name: 'B' },
            ],
          },
        },
        makeScreen('s-a', 'variant-a'),
        makeScreen('s-b', 'variant-b'),
      ],
      edges: [
        seq('start', 'f'),
        { type: 'fork-edge', from: 'f.a', to: 's-a' },
        // "b" has no fork-edge
      ],
      screens: [
        { slug: 'variant-a', components: [] },
        { slug: 'variant-b', components: [] },
      ],
    };
    expect(codes(flow)).toContain('missing-edge');
    expect(messages(flow).some((m) => m.includes('"b"'))).toBe(true);
  });

  it('reports missing-edge when fork has only 1 arm', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'f',
          type: 'fork',
          props: { name: 'Variant fork', forks: [{ id: 'a', name: 'A' }] },
        },
        makeScreen('s-a', 'variant-a'),
      ],
      edges: [seq('start', 'f'), { type: 'fork-edge', from: 'f.a', to: 's-a' }],
      screens: [{ slug: 'variant-a', components: [] }],
    };
    expect(codes(flow)).toContain('missing-edge');
    expect(messages(flow).some((m) => m.includes('at least two are required'))).toBe(
      true,
    );
  });

  it('does not report missing-edge for arm count when fork has 2 arms', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'f',
          type: 'fork',
          props: {
            name: 'Variant fork',
            forks: [
              { id: 'a', name: 'A' },
              { id: 'b', name: 'B' },
            ],
          },
        },
        makeScreen('s-a', 'variant-a'),
        makeScreen('s-b', 'variant-b'),
      ],
      edges: [
        seq('start', 'f'),
        { type: 'fork-edge', from: 'f.a', to: 's-a' },
        { type: 'fork-edge', from: 'f.b', to: 's-b' },
      ],
      screens: [
        { slug: 'variant-a', components: [] },
        { slug: 'variant-b', components: [] },
      ],
    };
    expect(messages(flow).some((m) => m.includes('at least two are required'))).toBe(
      false,
    );
  });

  it('reports empty-fork when fork has no forks defined', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'f', type: 'fork', props: { name: 'F', forks: [] } },
        end,
      ],
      edges: [],
      screens: [],
    };
    expect(codes(flow)).toContain('empty-fork');
  });

  it('reports duplicate-fork-id when two forks share the same id', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'f',
          type: 'fork',
          props: {
            name: 'F',
            forks: [
              { id: 'arm', name: 'First' },
              { id: 'arm', name: 'Second' },
            ],
          },
        },
        end,
      ],
      edges: [],
      screens: [],
    };
    expect(codes(flow)).toContain('duplicate-fork-id');
  });

  it('reports unrouted-fork when a fork id in props has no fork-edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'f',
          type: 'fork',
          props: {
            name: 'F',
            forks: [
              { id: 'a', name: 'A' },
              { id: 'b', name: 'B' },
              { id: 'c', name: 'C' },
            ],
          },
        },
        makeScreen('sa', 'a'),
        makeScreen('sb', 'b'),
      ],
      edges: [
        seq('start', 'f'),
        { type: 'fork-edge', from: 'f.a', to: 'sa' },
        { type: 'fork-edge', from: 'f.b', to: 'sb' },
        // 'c' has no fork-edge
      ],
      screens: [
        { slug: 'a', components: [] },
        { slug: 'b', components: [] },
      ],
    };
    expect(codes(flow)).toContain('unrouted-fork');
    expect(messages(flow).some((m) => m.includes('"c"'))).toBe(true);
  });

  it('reports invalid-edge when fork-edge references a non-existent fork id', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'f',
          type: 'fork',
          props: { name: 'Variant fork', forks: [{ id: 'a', name: 'A' }] },
        },
        makeScreen('s-a', 'variant-a'),
        makeScreen('s-ghost', 'ghost'),
      ],
      edges: [
        seq('start', 'f'),
        { type: 'fork-edge', from: 'f.a', to: 's-a' },
        { type: 'fork-edge', from: 'f.ghost', to: 's-ghost' }, // "ghost" not in forks
      ],
      screens: [
        { slug: 'variant-a', components: [] },
        { slug: 'ghost', components: [] },
      ],
    };
    expect(codes(flow)).toContain('invalid-edge');
    expect(messages(flow).some((m) => m.includes('"ghost"'))).toBe(true);
  });
});

describe('path wiring', () => {
  it('reports missing-edge when path has no path-contains edges', () => {
    const flow: ExperimentFlow = {
      nodes: [start, { id: 'p', type: 'path', props: { name: 'P' } }],
      edges: [seq('start', 'p')],
    };
    expect(codes(flow)).toContain('missing-edge');
  });

  it('reports missing-edge when path has no sequential exit edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'p', type: 'path', props: { name: 'P' } },
        makeScreen('s1', 'step-a'),
      ],
      edges: [
        seq('start', 'p'),
        { type: 'path-contains', from: 'p', to: 's1', order: 0 },
        // no sequential edge from "p"
      ],
      screens: [{ slug: 'step-a', components: [] }],
    };
    expect(codes(flow)).toContain('missing-edge');
    expect(
      messages(flow).some((m) => m.includes('no sequential outgoing edge')),
    ).toBe(true);
  });

  it('reports ambiguous-edge when path has more than one sequential exit edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'p', type: 'path', props: { name: 'P' } },
        makeScreen('s1', 'step-a'),
        makeScreen('s-after1', 'after1'),
        makeScreen('s-after2', 'after2'),
      ],
      edges: [
        seq('start', 'p'),
        { type: 'path-contains', from: 'p', to: 's1', order: 0 },
        seq('p', 's-after1'),
        seq('p', 's-after2'),
      ],
      screens: [
        { slug: 'step-a', components: [] },
        { slug: 'after1', components: [] },
        { slug: 'after2', components: [] },
      ],
    };
    expect(codes(flow)).toContain('ambiguous-edge');
    expect(
      messages(flow).some((m) =>
        m.includes('sequential outgoing edges; at most one is allowed'),
      ),
    ).toBe(true);
  });

  it('reports invalid-edge when path-contains edge does not source from a path node', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'a'), makeScreen('s2', 'b')],
      edges: [
        seq('start', 's1'),
        { type: 'path-contains', from: 's1', to: 's2', order: 0 }, // s1 is a screen, not a path
      ],
      screens: [
        { slug: 'a', components: [] },
        { slug: 'b', components: [] },
      ],
    };
    expect(codes(flow)).toContain('invalid-edge');
  });
});

describe('loop wiring', () => {
  it('reports missing-edge when loop has no loop-template edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'loop', type: 'loop', props: { type: 'static', values: ['a'] } },
      ],
      edges: [seq('start', 'loop')],
    };
    expect(codes(flow)).toContain('missing-edge');
  });

  it('reports duplicate-edge when loop has more than one loop-template edge', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'loop', type: 'loop', props: { type: 'static', values: ['a'] } },
        makeScreen('s1', 'item-a'),
        makeScreen('s2', 'item-b'),
      ],
      edges: [
        seq('start', 'loop'),
        { type: 'loop-template', from: 'loop', to: 's1' },
        { type: 'loop-template', from: 'loop', to: 's2' },
      ],
      screens: [
        { slug: 'item-a', components: [] },
        { slug: 'item-b', components: [] },
      ],
    };
    expect(codes(flow)).toContain('duplicate-edge');
  });

  it('reports invalid-edge when loop-template does not source from a loop node', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'a'), makeScreen('s2', 'b')],
      edges: [
        seq('start', 's1'),
        { type: 'loop-template', from: 's1', to: 's2' }, // s1 is a screen, not a loop
      ],
      screens: [
        { slug: 'a', components: [] },
        { slug: 'b', components: [] },
      ],
    };
    expect(codes(flow)).toContain('invalid-edge');
  });
});

describe('screen definitions', () => {
  it('reports missing-screen when a screen node has no matching definition', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'missing-slug')],
      edges: [seq('start', 's1')],
      screens: [],
    };
    expect(codes(flow)).toContain('missing-screen');
    expect(messages(flow).some((m) => m.includes('"missing-slug"'))).toBe(true);
  });

  it('reports duplicate-screen when two definitions share a slug', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [seq('start', 's1')],
      screens: [
        { slug: 'welcome', components: [] },
        { slug: 'welcome', components: [] },
      ],
    };
    expect(codes(flow)).toContain('duplicate-screen');
  });

  it('reports unreferenced-screen when a definition has no matching screen node', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [seq('start', 's1')],
      screens: [
        { slug: 'welcome', components: [] },
        { slug: 'orphan', components: [] }, // no node references this
      ],
    };
    expect(codes(flow)).toContain('unreferenced-screen');
    expect(messages(flow).some((m) => m.includes('"orphan"'))).toBe(true);
  });
});

describe('nested node wiring', () => {
  it('does not require sequential edge from branch arm screens inside a loop template', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'loop', type: 'loop', props: { type: 'static', values: ['a', 'b'] } },
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'is-a',
                name: 'Is A',
                config: { type: 'simple', operator: 'eq', dataKey: '@loop.value', value: 'a' },
              },
            ],
          },
        },
        makeScreen('s-a', 'screen-a'),
        makeScreen('s-other', 'screen-other'),
        end,
      ],
      edges: [
        seq('start', 'loop'),
        { type: 'loop-template', from: 'loop', to: 'b' },
        { type: 'branch-condition', from: 'b.is-a', to: 's-a' },
        { type: 'branch-default', from: 'b', to: 's-other' },
        seq('loop', 'end'),
      ],
      screens: [
        { slug: 'screen-a', components: [] },
        { slug: 'screen-other', components: [] },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('does not require sequential edge from branch arm screens inside a path', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-before', 'before'),
        { id: 'p', type: 'path', props: { name: 'P' } },
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: { type: 'simple', operator: 'eq', dataKey: '$$before.answer', value: 'y' },
              },
            ],
          },
        },
        makeScreen('s-yes', 'yes-screen'),
        makeScreen('s-after', 'after'),
        end,
      ],
      edges: [
        seq('start', 's-before'),
        seq('s-before', 'p'),
        { type: 'path-contains', from: 'p', to: 'b', order: 0 },
        { type: 'branch-condition', from: 'b.yes', to: 's-yes' },
        { type: 'branch-default', from: 'b', to: 's-after' },
        { type: 'path-contains', from: 'p', to: 's-after', order: 1 },
        seq('p', 'end'),
      ],
      screens: [
        {
          slug: 'before',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: '?' },
            },
          ],
        },
        { slug: 'yes-screen', components: [] },
        { slug: 'after', components: [] },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('does not treat direct branch arm of a top-level branch as nested', () => {
    // Branch B is top-level (not inside a path/loop).
    // arm 'with-path' → path P → s-in-path  (s-in-path is nested via path-contains)
    // default arm      → s-direct            (NOT nested — B is top-level)
    // P and s-direct both need explicit sequential edges; s-in-path does not.
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-q', 'q'),
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'with-path',
                name: 'With path',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$q.answer',
                  value: 'y',
                },
              },
            ],
          },
        },
        { id: 'p', type: 'path', props: { name: 'P' } },
        makeScreen('s-in-path', 'in-path'),
        makeScreen('s-direct', 'direct'),
        end,
      ],
      edges: [
        seq('start', 's-q'),
        seq('s-q', 'b'),
        { type: 'branch-condition', from: 'b.with-path', to: 'p' },
        { type: 'branch-default', from: 'b', to: 's-direct' },
        { type: 'path-contains', from: 'p', to: 's-in-path', order: 0 },
        seq('p', 'end'),
        seq('s-direct', 'end'),
        // s-in-path has no sequential edge — nested inside p, no edge required
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: '?' },
            },
          ],
        },
        { slug: 'in-path', components: [] },
        { slug: 'direct', components: [] },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports missing-edge for the direct branch arm but not for the nested screen in its sibling path arm', () => {
    // Same as above, but s-direct is missing its sequential exit edge.
    // Only s-direct should be flagged — not s-in-path (nested) and not p (has its edge).
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-q', 'q'),
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'with-path',
                name: 'With path',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$q.answer',
                  value: 'y',
                },
              },
            ],
          },
        },
        { id: 'p', type: 'path', props: { name: 'P' } },
        makeScreen('s-in-path', 'in-path'),
        makeScreen('s-direct', 'direct'),
        end,
      ],
      edges: [
        seq('start', 's-q'),
        seq('s-q', 'b'),
        { type: 'branch-condition', from: 'b.with-path', to: 'p' },
        { type: 'branch-default', from: 'b', to: 's-direct' },
        { type: 'path-contains', from: 'p', to: 's-in-path', order: 0 },
        seq('p', 'end'),
        // missing: seq('s-direct', 'end')
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: '?' },
            },
          ],
        },
        { slug: 'in-path', components: [] },
        { slug: 'direct', components: [] },
      ],
    };
    const errs = validateExperiment(flow);
    expect(errs.map((e) => e.code)).toContain('missing-edge');
    expect(errs.some((e) => e.message.includes('"s-direct"'))).toBe(true);
    expect(errs.every((e) => !e.message.includes('"s-in-path"'))).toBe(true);
  });
});

describe('@ reference checks', () => {
  it('accepts @value in a loop template screen', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'loop',
          type: 'loop',
          props: { type: 'static', values: ['a', 'b'] },
        },
        makeScreen('s-item', 'item'),
        end,
      ],
      edges: [
        seq('start', 'loop'),
        { type: 'loop-template', from: 'loop', to: 's-item' },
        seq('loop', 'end'),
      ],
      screens: [
        {
          slug: 'item',
          components: [
            {
              componentFamily: 'response',
              template: 'likert-scale',
              props: {
                dataKey: 'score-{{@loop.value}}',
                label: 'Rate {{@loop.value}}',
                options: [
                  { label: 'Low', value: '1' },
                  { label: 'Medium', value: '2' },
                  { label: 'High', value: '3' },
                ],
              },
            },
          ],
        },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports invalid-reference for @value used outside a loop', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [seq('start', 's1')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'name', label: 'Hi {{@loop.value}}' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('invalid-reference');
    expect(messages(flow).some((m) => m.includes('not inside a loop'))).toBe(
      true,
    );
  });

  it('reports invalid-reference for @value in rich-text outside a loop', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'intro')],
      edges: [seq('start', 's1')],
      screens: [
        {
          slug: 'intro',
          components: [
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content: '## {{@loop.value}}' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('invalid-reference');
  });
});

describe('$ (single-dollar) reference checks', () => {
  it('accepts a $ reference to a response field in the same screen', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'name', label: 'Name' },
            },
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content: 'Hello {{$name}}' },
            },
          ],
        },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports unavailable-reference for a $ reference to a field not in the screen', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'name', label: 'Hello {{$other}}' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('reports unavailable-reference for a $ reference to a prior screen field ($ never crosses screens)', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'welcome'),
        makeScreen('s2', 'profile'),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 's2'), seq('s2', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'name', label: 'Name' },
            },
          ],
        },
        {
          slug: 'profile',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'note', label: 'Hi {{$name}}' },
            },
          ],
        },
      ],
    };
    // The same field is reachable as {{$$welcome.name}}, but $name is not.
    expect(codes(flow)).toContain('unavailable-reference');
  });
});

describe('$$ reference checks', () => {
  it('accepts a $$ reference to a screen that ran before', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), makeScreen('s2', 'profile'), end],
      edges: [seq('start', 's1'), seq('s1', 's2'), seq('s2', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'name', label: 'Name' },
            },
          ],
        },
        {
          slug: 'profile',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'note', label: 'Hi {{$$welcome.name}}' },
            },
          ],
        },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('accepts a $$ reference to a field nested inside a group on a prior screen', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), makeScreen('s2', 'profile'), end],
      edges: [seq('start', 's1'), seq('s1', 's2'), seq('s2', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'layout',
              template: 'group',
              props: {
                name: 'group',
                components: [
                  {
                    componentFamily: 'response',
                    template: 'text-input',
                    props: { dataKey: 'name', label: 'Name' },
                  },
                ],
              },
            },
          ],
        },
        {
          slug: 'profile',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'note', label: 'Hi {{$$welcome.name}}' },
            },
          ],
        },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('accepts a $$ reference into the interior of an object-valued response field', () => {
    // The response stores an object under "address"; the walk only records the
    // leaf key "welcome.address", so a reference to a nested field must resolve
    // against that ancestor.
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'welcome'),
        makeScreen('s2', 'profile'),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 's2'), seq('s2', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'address', label: 'Address' },
            },
          ],
        },
        {
          slug: 'profile',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'note', label: 'You live in {{$$welcome.address.city}}' },
            },
          ],
        },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('accepts a $ reference into the interior of a same-screen object-valued field', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'address', label: 'Address' },
            },
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content: 'City: {{$address.city}}' },
            },
          ],
        },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('does not match a sibling key that shares a prefix segment', () => {
    // "$$welcome.addressLine" must NOT resolve against the key "welcome.address".
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'welcome'),
        makeScreen('s2', 'profile'),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 's2'), seq('s2', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'address', label: 'Address' },
            },
          ],
        },
        {
          slug: 'profile',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'note', label: 'Hi {{$$welcome.addressLine}}' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('reports unavailable-reference for a $$ token not yet written', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [seq('start', 's1')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'name', label: 'Hi {{$$other.name}}' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('reports unwrapped-token for a bare $$ ref embedded in label text', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome')],
      edges: [seq('start', 's1')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'name', label: 'Hello $$welcome.name' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unwrapped-token');
  });

  it('reports unwrapped-token for a bare $$ ref embedded in rich-text content', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), makeScreen('s2', 'profile'), end],
      edges: [seq('start', 's1'), seq('s1', 's2'), seq('s2', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'name', label: 'Name' },
            },
          ],
        },
        {
          slug: 'profile',
          components: [
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content: 'Welcome back $$welcome.name, glad to see you' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unwrapped-token');
  });

  it('accepts a $$ reference to data written inside a path', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'path-info', type: 'path', props: { name: 'Info' } },
        makeScreen('s-age', 'demographics'),
        makeScreen('s-after', 'after'),
        end,
      ],
      edges: [
        seq('start', 'path-info'),
        { type: 'path-contains', from: 'path-info', to: 's-age', order: 0 },
        seq('path-info', 's-after'),
        seq('s-after', 'end'),
      ],
      screens: [
        {
          slug: 'demographics',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'age', label: 'Age' },
            },
          ],
        },
        {
          slug: 'after',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: {
                dataKey: 'note',
                label: '{{$$path-info.demographics.age}}',
              },
            },
          ],
        },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports unavailable-reference for data written only in one branch', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-before', 'before'),
        {
          id: 'branch',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$before.answer',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s-yes', 'branch-yes'),
        makeScreen('s-no', 'branch-no'),
        makeScreen('s-after', 'after'),
      ],
      edges: [
        seq('start', 's-before'),
        seq('s-before', 'branch'),
        { type: 'branch-condition', from: 'branch.yes', to: 's-yes' },
        { type: 'branch-default', from: 'branch', to: 's-no' },
        seq('s-yes', 's-after'),
        seq('s-no', 's-after'),
      ],
      screens: [
        {
          slug: 'before',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: '?' },
            },
          ],
        },
        {
          slug: 'branch-yes',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'extra', label: 'Extra' },
            },
          ],
        },
        { slug: 'branch-no', components: [] },
        {
          slug: 'after',
          // "extra" is only written in the yes branch — not guaranteed
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'x', label: '{{$$branch-yes.extra}}' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('accepts a $$ reference to data written before a branch', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-before', 'before'),
        {
          id: 'branch',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$before.answer',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s-yes', 'branch-yes'),
        makeScreen('s-no', 'branch-no'),
        makeScreen('s-after', 'after'),
        end,
      ],
      edges: [
        seq('start', 's-before'),
        seq('s-before', 'branch'),
        { type: 'branch-condition', from: 'branch.yes', to: 's-yes' },
        { type: 'branch-default', from: 'branch', to: 's-no' },
        seq('s-yes', 's-after'),
        seq('s-no', 's-after'),
        seq('s-after', 'end'),
      ],
      screens: [
        {
          slug: 'before',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: '?' },
            },
          ],
        },
        { slug: 'branch-yes', components: [] },
        { slug: 'branch-no', components: [] },
        {
          slug: 'after',
          // "answer" was written before the branch — always available
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'x', label: '{{$$before.answer}}' },
            },
          ],
        },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });
});

describe('condition reference checks', () => {
  it('accepts a valid $$ reference in a branch condition', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'welcome'),
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$welcome.answer',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s-yes', 'yes'),
        makeScreen('s-no', 'no'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'b'),
        { type: 'branch-condition', from: 'b.yes', to: 's-yes' },
        { type: 'branch-default', from: 'b', to: 's-no' },
        seq('s-yes', 'end'),
        seq('s-no', 'end'),
      ],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: '?' },
            },
          ],
        },
        { slug: 'yes', components: [] },
        { slug: 'no', components: [] },
      ],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports unavailable-reference when condition references data not yet written', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            // References $$future.answer but no screen has run yet
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$future.answer',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s-yes', 'yes'),
        makeScreen('s-no', 'no'),
      ],
      edges: [
        seq('start', 'b'),
        { type: 'branch-condition', from: 'b.yes', to: 's-yes' },
        { type: 'branch-default', from: 'b', to: 's-no' },
      ],
      screens: [
        { slug: 'yes', components: [] },
        { slug: 'no', components: [] },
      ],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('reports invalid-reference when condition uses @value outside a loop', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'yes',
                name: 'Yes',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '@loop.value',
                  value: 'y',
                },
              },
            ],
          },
        },
        makeScreen('s-yes', 'yes'),
        makeScreen('s-no', 'no'),
      ],
      edges: [
        seq('start', 'b'),
        { type: 'branch-condition', from: 'b.yes', to: 's-yes' },
        { type: 'branch-default', from: 'b', to: 's-no' },
      ],
      screens: [
        { slug: 'yes', components: [] },
        { slug: 'no', components: [] },
      ],
    };
    expect(codes(flow)).toContain('invalid-reference');
  });
});

describe('shared option references', () => {
  function makeRadioScreen(optionsValue: string | object[]) {
    return {
      slug: 'q',
      components: [
        {
          componentFamily: 'response' as const,
          template: 'radio' as const,
          props: {
            dataKey: 'answer',
            label: 'Pick one',
            options: optionsValue as any,
          },
        },
      ],
    };
  }

  it('passes when %name resolves to a key in experiment.options', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'q'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      options: { 'yes-no': [{ label: 'Yes', value: 'yes' }] },
      screens: [makeRadioScreen('%yes-no')],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports unknown-shared-options when %name is not in experiment.options', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'q')],
      edges: [seq('start', 's1')],
      screens: [makeRadioScreen('%missing')],
    };
    const errs = validateExperiment(flow);
    expect(errs.map((e) => e.code)).toContain('unknown-shared-options');
    expect(
      errs.find((e) => e.code === 'unknown-shared-options')!.message,
    ).toContain('%missing');
  });

  it('passes when options is an inline array (no % reference)', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'q'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [makeRadioScreen([{ label: 'Yes', value: 'yes' }])],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('passes when options is a $$ reference (not a % reference)', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'q')],
      edges: [seq('start', 's1')],
      screens: [makeRadioScreen('$$other-screen.data-key' as any)],
    };
    const codes = validateExperiment(flow).map((e) => e.code);
    expect(codes).not.toContain('unknown-shared-options');
  });

  it('reports unknown-shared-options for unsupported template placeholders in % references', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'q')],
      edges: [seq('start', 's1')],
      screens: [makeRadioScreen('%mirada-{{loop.value}}')],
    };
    const errs = validateExperiment(flow);
    expect(errs.map((e) => e.code)).toContain('unknown-shared-options');
    expect(
      errs.find((e) => e.code === 'unknown-shared-options')!.message,
    ).toContain('%mirada-{{loop.value}}');
  });
});

// ─── Compute node ────────────────────────────────────────────────────────────

function makeCompute(
  id: string,
  computations: any[] = [],
): ExperimentFlow['nodes'][0] {
  return { id, type: 'compute' as const, props: { name: id, computations } };
}

describe('compute node wiring', () => {
  it('passes a valid compute node with sequential exit edge', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeCompute('c1'), makeScreen('s1', 'end'), end],
      edges: [seq('start', 'c1'), seq('c1', 's1'), seq('s1', 'end')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('passes a compute node with no sequential exit edge (end of flow)', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'q'), makeCompute('c1'), end],
      edges: [seq('start', 's1'), seq('s1', 'c1'), seq('c1', 'end')],
      screens: [{ slug: 'q', components: [] }],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });
});

describe('compute node reference checks', () => {
  it('reports unavailable-reference for a $$ ref not yet written', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$q.score'] },
          },
        ]),
        makeScreen('s1', 'end'),
        end,
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1'), seq('s1', 'end')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('passes when $$ ref is available from a prior screen', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$q.score'] },
          },
        ]),
        makeScreen('s2', 'end'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'c1'),
        seq('c1', 's2'),
        seq('s2', 'end'),
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).toEqual([]);
  });

  it('reports unknown-compute-output-reference when $outputKey references a key not yet defined in the same node', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          // level references $total but total is defined AFTER level — wrong order
          {
            outputKey: 'level',
            formula: {
              type: 'conditional',
              condition: {
                type: 'simple',
                operator: 'gte',
                dataKey: '$total',
                value: 10,
              },
              then: 'high',
              else: 'low',
            },
          },
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$q.score'] },
          },
        ]),
        makeScreen('s2', 'end'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'c1'),
        seq('c1', 's2'),
        seq('s2', 'end'),
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).toContain('unknown-compute-output-reference');
  });

  it('passes when $outputKey references an earlier output in the same node', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$q.score'] },
          },
          {
            outputKey: 'level',
            formula: {
              type: 'conditional',
              condition: {
                type: 'simple',
                operator: 'gte',
                dataKey: '$total',
                value: 10,
              },
              then: 'high',
              else: 'low',
            },
          },
        ]),
        makeScreen('s2', 'end'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'c1'),
        seq('c1', 's2'),
        seq('s2', 'end'),
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).toEqual([]);
  });

  it('unknown-compute-output-reference: $nonexistent never declared in the node → error', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$ghost'] },
          },
        ]),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 'c1'), seq('c1', 'end')],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unknown-compute-output-reference');
  });

  it('unknown-compute-output-reference: $later references output declared after current one → error', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'level',
            formula: {
              type: 'conditional',
              condition: {
                type: 'simple',
                operator: 'gte',
                dataKey: '$total',
                value: 10,
              },
              then: 'high',
              else: 'low',
            },
          },
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$q.score'] },
          },
        ]),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 'c1'), seq('c1', 'end')],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unknown-compute-output-reference');
  });

  it('unknown-compute-output-reference: $earlier referencing a prior output → no error', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$q.score'] },
          },
          {
            outputKey: 'level',
            formula: {
              type: 'conditional',
              condition: {
                type: 'simple',
                operator: 'gte',
                dataKey: '$total',
                value: 10,
              },
              then: 'high',
              else: 'low',
            },
          },
        ]),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 'c1'), seq('c1', 'end')],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).not.toContain('unknown-compute-output-reference');
  });

  it('unknown-compute-output-reference: $$ inputs never trigger this code (unavailable-reference instead)', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$notwritten.score'] },
          },
        ]),
        end,
      ],
      edges: [seq('start', 'c1'), seq('c1', 'end')],
      screens: [],
    };
    const errorCodes = codes(flow);
    expect(errorCodes).not.toContain('unknown-compute-output-reference');
    expect(errorCodes).toContain('unavailable-reference');
  });

  it('unknown-compute-output-reference: $out.subpath into a prior output → no error (first segment checked)', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'stats',
            formula: { type: 'sum', inputs: ['$$q.score'] },
          },
          {
            outputKey: 'derived',
            formula: { type: 'sum', inputs: ['$stats.nested'] },
          },
        ]),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 'c1'), seq('c1', 'end')],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).not.toContain('unknown-compute-output-reference');
  });

  it('adds compute outputs to the available set for downstream nodes', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$q.score'] },
          },
        ]),
        makeScreen('s2', 'result'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'c1'),
        seq('c1', 's2'),
        seq('s2', 'end'),
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
        {
          slug: 'result',
          components: [
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content: 'Your score: {{$$c1.total}}' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toEqual([]);
  });

  it('reports duplicate-lookup-key when a lookup table has two entries with the same when value', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'level',
            formula: {
              type: 'lookup',
              input: '$$q.score',
              table: [
                { when: 5, then: 'mild' },
                { when: 5, then: 'moderate' },
              ],
            },
          },
        ]),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 'c1'), seq('c1', 'end')],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('duplicate-lookup-key');
  });

  it('scopes compute outputs under path id when inside a path', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'path-a', type: 'path' as const, props: { name: 'A' } },
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'total',
            formula: { type: 'sum', inputs: ['$$path-a.q.score'] },
          },
        ]),
        makeScreen('s2', 'result'),
        end,
      ],
      edges: [
        seq('start', 'path-a'),
        { type: 'path-contains', from: 'path-a', to: 's1', order: 0 },
        { type: 'path-contains', from: 'path-a', to: 'c1', order: 1 },
        seq('path-a', 's2'),
        seq('s2', 'end'),
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
        {
          slug: 'result',
          components: [
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content: '{{$$path-a.c1.total}}' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toEqual([]);
  });

  it('reports duplicate-lookup-key when when values are equal after numeric coercion (5 vs "5")', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'level',
            formula: {
              type: 'lookup',
              input: '$$q.score',
              table: [
                { when: 5, then: 'mild' },
                { when: '5' as any, then: 'duplicate' },
              ],
            },
          },
        ]),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 'c1'), seq('c1', 'end')],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'score', label: 'Score' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('duplicate-lookup-key');
  });

  it('reports duplicate-output-key when two computations share the same outputKey', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          { outputKey: 'total', formula: { type: 'sum', inputs: ['$$q.a'] } },
          { outputKey: 'total', formula: { type: 'sum', inputs: ['$$q.b'] } },
        ]),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 'c1'), seq('c1', 'end')],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'a', label: 'A' },
            },
            {
              componentFamily: 'response',
              template: 'numeric-input',
              props: { dataKey: 'b', label: 'B' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('duplicate-output-key');
  });
});

describe('compute node — sample formula validation', () => {
  it('passes with a static inline pool', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'selected',
            formula: { type: 'sample', input: ['a', 'b', 'c'], n: 2 },
          },
        ]),
        makeScreen('s1', 'end'),
        end,
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1'), seq('s1', 'end')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('passes when $$ input is available from a prior screen', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'selected',
            formula: { type: 'sample', input: '$$q.pool', n: 3 },
          },
        ]),
        makeScreen('s2', 'end'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'c1'),
        seq('c1', 's2'),
        seq('s2', 'end'),
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'pool', label: 'Pool' },
            },
          ],
        },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).toEqual([]);
  });

  it('reports unavailable-reference when $$ input is not yet written', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'selected',
            formula: { type: 'sample', input: '$$q.pool', n: 3 },
          },
        ]),
        makeScreen('s1', 'end'),
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('reports invalid-sample-size when n is zero or negative', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'selectedA',
            formula: { type: 'sample', input: ['a', 'b', 'c'], n: 0 },
          },
          {
            outputKey: 'selectedB',
            formula: { type: 'sample', input: ['a', 'b', 'c'], n: -1 },
          },
        ]),
        makeScreen('s1', 'end'),
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toContain('invalid-sample-size');
  });

  it('reports invalid-sample-size when n is not an integer', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'selected',
            formula: { type: 'sample', input: ['a', 'b', 'c'], n: 1.5 },
          },
        ]),
        makeScreen('s1', 'end'),
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toContain('invalid-sample-size');
  });
});

describe('compute node — split formula validation', () => {
  it('passes with a static inline list (size mode)', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'bins',
            formula: { type: 'split', input: ['a', 'b', 'c'], mode: 'size', n: 2 } as any,
          },
        ]),
        makeScreen('s1', 'end'),
        end,
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1'), seq('s1', 'end')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toEqual([]);
  });

  it('reports invalid-split-size when size is zero or negative', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'binsA',
            formula: { type: 'split', input: ['a', 'b', 'c'], mode: 'size', n: 0 } as any,
          },
          {
            outputKey: 'binsB',
            formula: { type: 'split', input: ['a', 'b', 'c'], mode: 'into', n: -2 } as any,
          },
        ]),
        makeScreen('s1', 'end'),
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toContain('invalid-split-size');
  });

  it('reports invalid-split-size when into is not an integer', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'bins',
            formula: { type: 'split', input: ['a', 'b', 'c'], mode: 'into', n: 1.5 } as any,
          },
        ]),
        makeScreen('s1', 'end'),
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toContain('invalid-split-size');
  });

  it('reports split-bins-exceed-items when into exceeds an inline list length', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'bins',
            formula: { type: 'split', input: ['a', 'b'], mode: 'into', n: 3 } as any,
          },
        ]),
        makeScreen('s1', 'end'),
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toContain('split-bins-exceed-items');
  });

  it('does not report split-bins-exceed-items for a dynamic reference', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        makeCompute('c1', [
          {
            outputKey: 'bins',
            formula: { type: 'split', input: '$$q.items', mode: 'into', n: 50 } as any,
          },
        ]),
        makeScreen('s2', 'end'),
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'c1'),
        seq('c1', 's2'),
        seq('s2', 'end'),
      ],
      screens: [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'items', label: 'Items' },
            },
          ],
        },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).not.toContain('split-bins-exceed-items');
  });

  it('reports unavailable-reference when $$ input is not yet written', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c1', [
          {
            outputKey: 'bins',
            formula: { type: 'split', input: '$$q.items', mode: 'size', n: 2 } as any,
          },
        ]),
        makeScreen('s1', 'end'),
      ],
      edges: [seq('start', 'c1'), seq('c1', 's1')],
      screens: [{ slug: 'end', components: [] }],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });
});

describe('compute node — loop-aggregate formula validation', () => {
  const loopNode = {
    id: 'trial-loop',
    type: 'loop' as const,
    props: {
      type: 'static' as const,
      values: [{ correct: 'a' }, { correct: 'b' }],
    },
  };

  function makePickCompute(loopId: string) {
    return makeCompute('c1', [
      {
        outputKey: 'score',
        formula: {
          type: 'loop-aggregate',
          loopId,
          op: 'count',
          where: {
            type: 'simple',
            operator: 'eq',
            dataKey: `@${loopId}.trial.answer`,
            value: `@${loopId}.value.correct`,
          },
        },
      },
    ]);
  }

  it('passes when loopId resolves to a loop node', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-pick', 'pick'),
        loopNode,
        makeScreen('s-trial', 'trial'),
        makePickCompute('trial-loop'),
        makeScreen('s-end', 'end'),
        end,
      ],
      edges: [
        seq('start', 's-pick'),
        seq('s-pick', 'trial-loop'),
        { type: 'loop-template', from: 'trial-loop', to: 's-trial' },
        seq('trial-loop', 'c1'),
        seq('c1', 's-end'),
        seq('s-end', 'end'),
      ],
      screens: [
        {
          slug: 'pick',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'items', label: 'Items' },
            },
          ],
        },
        {
          slug: 'trial',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'answer', label: 'Answer' },
            },
          ],
        },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).toEqual([]);
  });

  it('reports unknown-node when loopId does not reference a loop node', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-pick', 'pick'),
        loopNode,
        makeScreen('s-trial', 'trial'),
        makePickCompute('nonexistent-loop'),
        makeScreen('s-end', 'end'),
        end,
      ],
      edges: [
        seq('start', 's-pick'),
        seq('s-pick', 'trial-loop'),
        { type: 'loop-template', from: 'trial-loop', to: 's-trial' },
        seq('trial-loop', 'c1'),
        seq('c1', 's-end'),
        seq('s-end', 'end'),
      ],
      screens: [
        {
          slug: 'pick',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'items', label: 'Items' },
            },
          ],
        },
        { slug: 'trial', components: [] },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).toContain('unknown-node');
  });

  it('reports unknown-node when loopId references a non-loop node', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-pick', 'pick'),
        loopNode,
        makeScreen('s-trial', 'trial'),
        makePickCompute('s-pick'),
        makeScreen('s-end', 'end'),
        end,
      ],
      edges: [
        seq('start', 's-pick'),
        seq('s-pick', 'trial-loop'),
        { type: 'loop-template', from: 'trial-loop', to: 's-trial' },
        seq('trial-loop', 'c1'),
        seq('c1', 's-end'),
        seq('s-end', 'end'),
      ],
      screens: [
        {
          slug: 'pick',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'items', label: 'Items' },
            },
          ],
        },
        { slug: 'trial', components: [] },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).toContain('unknown-node');
  });

  it('reports invalid-reference when loop-aggregate @ refs target another loop', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s-pick', 'pick'),
        loopNode,
        makeScreen('s-trial', 'trial'),
        makeCompute('c1', [
          {
            outputKey: 'score',
            formula: {
              type: 'loop-aggregate',
              loopId: 'trial-loop',
              op: 'count',
              where: {
                type: 'simple',
                operator: 'eq',
                dataKey: '@other-loop.trial.answer',
                value: '@trial-loop.value.correct',
              },
            },
          },
        ]),
        makeScreen('s-end', 'end'),
        end,
      ],
      edges: [
        seq('start', 's-pick'),
        seq('s-pick', 'trial-loop'),
        { type: 'loop-template', from: 'trial-loop', to: 's-trial' },
        seq('trial-loop', 'c1'),
        seq('c1', 's-end'),
        seq('s-end', 'end'),
      ],
      screens: [
        {
          slug: 'pick',
          components: [
            {
              componentFamily: 'response',
              template: 'text-input',
              props: { dataKey: 'items', label: 'Items' },
            },
          ],
        },
        { slug: 'trial', components: [] },
        { slug: 'end', components: [] },
      ],
    };
    expect(codes(flow)).toContain('invalid-reference');
  });
});

describe('compute node — collect-loop formula validation', () => {
  const loopNode = {
    id: 'q-loop',
    type: 'loop' as const,
    props: { type: 'static' as const, values: ['a', 'b'] },
  };

  function makeCollectCompute(loopId: string) {
    return makeCompute('c1', [
      {
        outputKey: 'ans',
        formula: { type: 'collect-loop', loopId, screen: 'trial' } as any,
      },
    ]);
  }

  function flowWith(loopId: string): ExperimentFlow {
    return {
      nodes: [
        start,
        loopNode,
        makeScreen('s-trial', 'trial'),
        makeCollectCompute(loopId),
        makeScreen('s-end', 'end'),
        end,
      ],
      edges: [
        seq('start', 'q-loop'),
        { type: 'loop-template', from: 'q-loop', to: 's-trial' },
        seq('q-loop', 'c1'),
        seq('c1', 's-end'),
        seq('s-end', 'end'),
      ],
      screens: [
        { slug: 'trial', components: [] },
        { slug: 'end', components: [] },
      ],
    };
  }

  it('passes when loopId resolves to a loop node', () => {
    expect(codes(flowWith('q-loop'))).toEqual([]);
  });

  it('reports unknown-node when loopId does not reference a loop node', () => {
    expect(codes(flowWith('nope'))).toContain('unknown-node');
  });
});

describe('cyclic-flow', () => {
  it('reports cyclic-flow when two screens form a sequential cycle', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'pg1'), makeScreen('s2', 'pg2'), end],
      edges: [
        seq('start', 's1'),
        seq('s1', 's2'),
        seq('s2', 's1'),
      ],
      screens: [
        { slug: 'pg1', components: [] },
        { slug: 'pg2', components: [] },
      ],
    };
    expect(codes(flow)).toContain('cyclic-flow');
  });

  it('does not report cyclic-flow for a valid linear flow', () => {
    expect(codes(minimalFlow)).not.toContain('cyclic-flow');
  });
});

describe('unreachable-node', () => {
  it('reports unreachable-node for a screen with no incoming edges', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'pg1'),
        makeScreen('orphan', 'pg2'),
        end,
      ],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        { slug: 'pg1', components: [] },
        { slug: 'pg2', components: [] },
      ],
    };
    expect(codes(flow)).toContain('unreachable-node');
  });

  it('does not report unreachable-node for a valid flow', () => {
    expect(codes(minimalFlow)).not.toContain('unreachable-node');
  });
});

describe('button payload reference checks', () => {
  it('does not report unavailable-reference when a branch condition uses a $$ key written by a button payload', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('first'),
        {
          id: 'branch',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'more',
                name: 'More',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$first.answer',
                  value: 'yes',
                },
              },
            ],
          },
        },
        makeScreen('extra'),
        end,
      ],
      edges: [
        seq('start', 'first'),
        seq('first', 'branch'),
        { type: 'branch-condition', from: 'branch.more', to: 'extra' },
        { type: 'branch-default', from: 'branch', to: 'end' },
        seq('extra', 'end'),
      ],
      screens: [
        {
          slug: 'first',
          components: [
            {
              componentFamily: 'layout',
              template: 'button',
              props: { text: 'Yes', payload: { dataKey: 'answer', value: 'yes' } },
            },
            {
              componentFamily: 'layout',
              template: 'button',
              props: { text: 'No', payload: { dataKey: 'answer', value: 'no' } },
            },
          ],
        },
        { slug: 'extra', components: [] },
      ],
    };
    expect(codes(flow)).not.toContain('unavailable-reference');
  });

  it('reports unavailable-reference when a branch condition uses a $$ key that no button on the screen provides', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('first'),
        {
          id: 'branch',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'more',
                name: 'More',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$first.missing-key',
                  value: 'yes',
                },
              },
            ],
          },
        },
        end,
      ],
      edges: [
        seq('start', 'first'),
        seq('first', 'branch'),
        { type: 'branch-default', from: 'branch', to: 'end' },
      ],
      screens: [
        {
          slug: 'first',
          components: [
            {
              componentFamily: 'layout',
              template: 'button',
              props: { text: 'Yes', payload: { dataKey: 'answer', value: 'yes' } },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('button without payload does not contribute any key to the available set', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('first'),
        {
          id: 'branch',
          type: 'branch',
          props: {
            name: 'B',
            branches: [
              {
                id: 'more',
                name: 'More',
                config: {
                  type: 'simple',
                  operator: 'eq',
                  dataKey: '$$first.answer',
                  value: 'yes',
                },
              },
            ],
          },
        },
        end,
      ],
      edges: [
        seq('start', 'first'),
        seq('first', 'branch'),
        { type: 'branch-default', from: 'branch', to: 'end' },
      ],
      screens: [
        {
          slug: 'first',
          components: [
            {
              componentFamily: 'layout',
              template: 'button',
              props: { text: 'Continue' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unavailable-reference');
  });
});

describe('severity', () => {
  it('assigns severity warning to unreferenced-screen', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'pg'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        { slug: 'pg', components: [] },
        { slug: 'unused', components: [] },
      ],
    };
    const errors = validateExperiment(flow);
    const unreferenced = errors.find((e) => e.code === 'unreferenced-screen');
    expect(unreferenced?.severity).toBe('warning');
  });

  it('leaves severity undefined (error) for structural errors', () => {
    const errors = validateExperiment({
      nodes: [end],
      edges: [],
      screens: [],
    });
    const structural = errors.find((e) => e.code === 'missing-start');
    expect(structural?.severity).toBeUndefined();
  });
});

describe('loop itemKey', () => {
  function loopFlow(
    props: Extract<
      ExperimentFlow['nodes'][number],
      { type: 'loop' }
    >['props'],
  ): ExperimentFlow {
    return {
      nodes: [
        start,
        { id: 'loop', type: 'loop', props },
        makeScreen('item', 'item'),
        end,
      ],
      edges: [
        seq('start', 'loop'),
        { type: 'loop-template', from: 'loop', to: 'item' },
        seq('loop', 'end'),
      ],
      screens: [{ slug: 'item', components: [] }],
    };
  }

  it('flags a static loop whose object value is missing the itemKey property', () => {
    const flow = loopFlow({
      type: 'static',
      values: [{ id: 'cat' }, { label: 'no-id-here' }],
      itemKey: 'id',
    });
    expect(codes(flow)).toContain('loop-item-key-missing');
  });

  it('flags a static loop whose itemKey property value is null or undefined', () => {
    // Present-but-nullish values fall back to the index at runtime, so they are
    // flagged the same as a fully missing property.
    expect(
      codes(
        loopFlow({
          type: 'static',
          values: [{ id: 'cat' }, { id: null }],
          itemKey: 'id',
        }),
      ),
    ).toContain('loop-item-key-missing');
    expect(
      codes(
        loopFlow({
          type: 'static',
          values: [{ id: undefined }],
          itemKey: 'id',
        }),
      ),
    ).toContain('loop-item-key-missing');
  });

  it('does not flag a static loop where every object has the itemKey property', () => {
    const flow = loopFlow({
      type: 'static',
      values: [{ id: 'cat' }, { id: 'dog' }],
      itemKey: 'id',
    });
    expect(codes(flow)).not.toContain('loop-item-key-missing');
  });

  it('does not flag string values when itemKey is set (no-op for strings)', () => {
    const flow = loopFlow({
      type: 'static',
      values: ['red', 'blue'],
      itemKey: 'id',
    });
    expect(codes(flow)).not.toContain('loop-item-key-missing');
  });

  it('does not flag object loops without an itemKey', () => {
    const flow = loopFlow({
      type: 'static',
      values: [{ label: 'a' }, { label: 'b' }],
    });
    expect(codes(flow)).not.toContain('loop-item-key-missing');
  });
});

describe('randomized for-each validation', () => {
  function flowWithForeach(props: Record<string, unknown>): ExperimentFlow {
    return {
      nodes: [start, makeScreen('s1', 'test'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        {
          slug: 'test',
          components: [
            {
              componentFamily: 'control',
              template: 'for-each',
              props: {
                id: 'items',
                component: {
                  componentFamily: 'content',
                  template: 'rich-text',
                  props: { content: '{{#items.value}}' },
                },
                ...props,
              },
            },
          ],
        },
      ],
    } as ExperimentFlow;
  }

  it('flags randomized:true on a $-prefixed dynamic for-each', () => {
    const flow = flowWithForeach({
      type: 'dynamic',
      dataKey: '$liveValues',
      randomized: true,
    });
    expect(codes(flow)).toContain('invalid-randomized-foreach');
    expect(categories(flow)).toContain('component');
  });

  it('allows randomized:true on a $$-prefixed dynamic for-each', () => {
    const flow = flowWithForeach({
      type: 'dynamic',
      dataKey: '$$items',
      randomized: true,
    });
    expect(codes(flow)).not.toContain('invalid-randomized-foreach');
  });

  it('allows randomized:true on @ and # prefixed dynamic for-each', () => {
    expect(
      codes(
        flowWithForeach({
          type: 'dynamic',
          dataKey: '@loopId',
          randomized: true,
        }),
      ),
    ).not.toContain('invalid-randomized-foreach');
    expect(
      codes(
        flowWithForeach({
          type: 'dynamic',
          dataKey: '#outerForeach',
          randomized: true,
        }),
      ),
    ).not.toContain('invalid-randomized-foreach');
  });

  it('allows randomized:true on a static for-each', () => {
    const flow = flowWithForeach({
      type: 'static',
      values: ['a', 'b'],
      randomized: true,
    });
    expect(codes(flow)).not.toContain('invalid-randomized-foreach');
  });

  it('does not flag a $-prefixed dynamic for-each that is not randomized', () => {
    const flow = flowWithForeach({
      type: 'dynamic',
      dataKey: '$liveValues',
    });
    expect(codes(flow)).not.toContain('invalid-randomized-foreach');
  });
});

describe('dictionary (i18n) references', () => {
  function flowWithDict(
    dictionary: ExperimentFlow['dictionary'],
    content: string,
    extra: Partial<ExperimentFlow> = {},
  ): ExperimentFlow {
    return {
      nodes: [start, makeScreen('s1', 'welcome'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content },
            },
          ],
        },
      ],
      dictionary,
      ...extra,
    };
  }

  it('accepts a [[key]] that exists in all locales', () => {
    const flow = flowWithDict(
      { en: { greeting: 'Hello' }, es: { greeting: 'Hola' } },
      '[[greeting]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).not.toContain('unknown-dictionary-key');
    expect(codes(flow)).not.toContain('dictionary-locale-mismatch');
  });

  it('flags a [[key]] absent from every locale', () => {
    const flow = flowWithDict(
      { en: { greeting: 'Hello' }, es: { greeting: 'Hola' } },
      '[[missing]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).toContain('unknown-dictionary-key');
  });

  it('flags a [[key]] when the experiment has no dictionary at all', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'content',
              template: 'rich-text',
              props: { content: '[[greeting]]' },
            },
          ],
        },
      ],
    };
    expect(codes(flow)).toContain('unknown-dictionary-key');
  });

  it('flags a key present in one locale but missing in another (parity)', () => {
    const flow = flowWithDict(
      { en: { greeting: 'Hello', footer: 'Bye' }, es: { greeting: 'Hola' } },
      '[[greeting]]',
      { defaultLocale: 'en' },
    );
    const found = validateExperiment(flow).find(
      (e) => e.code === 'dictionary-locale-mismatch',
    );
    expect(found).toBeDefined();
    expect(found?.message).toContain('footer');
    expect(found?.message).toContain('es');
  });

  it('does not flag parity when all locales share the same keys', () => {
    const flow = flowWithDict(
      { en: { a: '1', b: '2' }, es: { a: '1', b: '2' } },
      '[[a]] [[b]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).not.toContain('dictionary-locale-mismatch');
  });

  it('flags an unknown [[key]] referenced in a shared option label', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'radio',
              props: { label: 'Q', dataKey: 'q', options: '%scale' },
            },
          ],
        },
      ],
      options: { scale: [{ label: '[[opt.unknown]]', value: 'a' }] },
      dictionary: { en: { other: 'x' }, es: { other: 'y' } },
      defaultLocale: 'en',
    };
    expect(codes(flow)).toContain('unknown-dictionary-key');
  });

  it('accepts a [[key]] in a shared option label defined in all locales', () => {
    const flow: ExperimentFlow = {
      nodes: [start, makeScreen('s1', 'welcome'), end],
      edges: [seq('start', 's1'), seq('s1', 'end')],
      screens: [
        {
          slug: 'welcome',
          components: [
            {
              componentFamily: 'response',
              template: 'radio',
              props: { label: 'Q', dataKey: 'q', options: '%scale' },
            },
          ],
        },
      ],
      options: { scale: [{ label: '[[opt.yes]]', value: 'a' }] },
      dictionary: {
        en: { opt: { yes: 'Yes' } },
        es: { opt: { yes: 'Sí' } },
      },
      defaultLocale: 'en',
    };
    expect(codes(flow)).not.toContain('unknown-dictionary-key');
  });

  it('flags a defaultLocale that is not a key of the dictionary', () => {
    const flow = flowWithDict(
      { en: { greeting: 'Hello' }, es: { greeting: 'Hola' } },
      '[[greeting]]',
      { defaultLocale: 'fr' },
    );
    expect(codes(flow)).toContain('unknown-default-locale');
  });

  it('detects [[key]] references nested in dictionary messages', () => {
    const flow = flowWithDict(
      { en: { intro: 'Hi [[absent]]' }, es: { intro: 'Hola [[absent]]' } },
      '[[intro]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).toContain('unknown-dictionary-key');
  });

  it('emits no dictionary errors for an experiment without dictionary or [[ ]] refs', () => {
    expect(codes(minimalFlow)).not.toContain('unknown-dictionary-key');
    expect(codes(minimalFlow)).not.toContain('dictionary-locale-mismatch');
    expect(codes(minimalFlow)).not.toContain('unknown-default-locale');
  });

  it('accepts a nested-tree dictionary referenced by dotted key', () => {
    const flow = flowWithDict(
      {
        en: { welcome: { title: 'Hello' } },
        es: { welcome: { title: 'Hola' } },
      },
      '[[welcome.title]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).not.toContain('unknown-dictionary-key');
    expect(codes(flow)).not.toContain('dictionary-locale-mismatch');
  });

  it('flags an unknown dotted key against a nested-tree dictionary', () => {
    const flow = flowWithDict(
      {
        en: { welcome: { title: 'Hello' } },
        es: { welcome: { title: 'Hola' } },
      },
      '[[welcome.subtitle]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).toContain('unknown-dictionary-key');
  });

  it('flags a collision between a flat dotted key and a nested path', () => {
    const flow = flowWithDict(
      {
        en: { 'welcome.title': 'Flat', welcome: { title: 'Nested' } },
        es: { 'welcome.title': 'Plano', welcome: { title: 'Anidado' } },
      },
      '[[welcome.title]]',
      { defaultLocale: 'en' },
    );
    const found = validateExperiment(flow).find(
      (e) => e.code === 'dictionary-key-collision',
    );
    expect(found).toBeDefined();
    expect(found?.message).toContain('welcome.title');
    expect(found?.message).toContain('en');
  });

  it('does not flag collision for distinct nested and flat keys', () => {
    const flow = flowWithDict(
      {
        en: { welcome: { title: 'Hi' }, 'survey.cta': 'Go' },
        es: { welcome: { title: 'Hola' }, 'survey.cta': 'Ir' },
      },
      '[[welcome.title]] [[survey.cta]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).not.toContain('dictionary-key-collision');
  });

  it('detects parity gaps across nested trees (dotted key missing in a locale)', () => {
    const flow = flowWithDict(
      {
        en: { welcome: { title: 'Hello', footer: 'Bye' } },
        es: { welcome: { title: 'Hola' } },
      },
      '[[welcome.title]]',
      { defaultLocale: 'en' },
    );
    const found = validateExperiment(flow).find(
      (e) => e.code === 'dictionary-locale-mismatch',
    );
    expect(found?.message).toContain('welcome.footer');
  });

  it('accepts a dynamic [[ ]] key when the family exists in all locales', () => {
    const flow = flowWithDict(
      {
        en: { experience: { lsd: 'About LSD', marijuana: 'About weed' } },
        es: { experience: { lsd: 'Sobre LSD', marijuana: 'Sobre la maria' } },
      },
      '[[experience.{{$$screen.drug}}]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).not.toContain('unknown-dictionary-key');
    expect(codes(flow)).not.toContain('dictionary-locale-mismatch');
  });

  it('flags a dynamic [[ ]] key whose static stem matches no defined key', () => {
    const flow = flowWithDict(
      { en: { greeting: 'Hello' }, es: { greeting: 'Hola' } },
      '[[experience.{{$$screen.drug}}]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).toContain('unknown-dictionary-key');
  });

  it('matches a mid-key {{ }} token to a single nested segment only', () => {
    // [[a.{{ }}.b]] must match a.<seg>.b, not a flat a.b nor a.x.y.b
    const ok = flowWithDict(
      { en: { a: { lsd: { b: 'ok' } } }, es: { a: { lsd: { b: 'bien' } } } },
      '[[a.{{$$screen.x}}.b]]',
      { defaultLocale: 'en' },
    );
    expect(codes(ok)).not.toContain('unknown-dictionary-key');

    const bad = flowWithDict(
      { en: { a: { b: 'ok' } }, es: { a: { b: 'bien' } } },
      '[[a.{{$$screen.x}}.b]]',
      { defaultLocale: 'en' },
    );
    expect(codes(bad)).toContain('unknown-dictionary-key');
  });

  it('still reports a per-locale parity gap for a dynamic family', () => {
    // experience.lsd only in en, experience.marijuana only in es: the dynamic
    // family "exists" in the union, but static parity still flags each gap.
    const flow = flowWithDict(
      {
        en: { experience: { lsd: 'About LSD' } },
        es: { experience: { marijuana: 'Sobre la maria' } },
      },
      '[[experience.{{$$screen.drug}}]]',
      { defaultLocale: 'en' },
    );
    expect(codes(flow)).not.toContain('unknown-dictionary-key');
    expect(codes(flow)).toContain('dictionary-locale-mismatch');
  });
});


// ─── Issue #120: gaps between validation and runtime ────────────────────────

// start → ...middle → end, chained with sequential edges.
function linear(
  middle: ExperimentFlow['nodes'],
  screens: ExperimentFlow['screens'] = [],
  extra: Partial<ExperimentFlow> = {},
): ExperimentFlow {
  const nodes = [start, ...middle, end];
  return {
    nodes,
    edges: nodes.slice(1).map((n, i) => seq(nodes[i].id, n.id)),
    screens,
    ...extra,
  };
}

const numberField = (dataKey: string) => ({
  componentFamily: 'response' as const,
  template: 'numeric-input' as const,
  props: { dataKey, label: dataKey },
});

describe('count formula @current', () => {
  it('accepts @current in count.where', () => {
    const flow = linear(
      [
        makeScreen('s-q', 'q'),
        makeCompute('c', [
          {
            outputKey: 'high',
            formula: {
              type: 'count',
              inputs: ['$$q.a', '$$q.b'],
              where: {
                type: 'simple',
                operator: 'gte',
                dataKey: '@current',
                value: 3,
              },
            },
          },
        ]),
      ],
      [{ slug: 'q', components: [numberField('a'), numberField('b')] }],
    );
    expect(validateExperiment(flow)).toEqual([]);
  });
});

const richText = (content: string) => ({
  componentFamily: 'content' as const,
  template: 'rich-text' as const,
  props: { content },
});

const radio = (dataKey: string, options: any, extra: object = {}) => ({
  componentFamily: 'response' as const,
  template: 'radio' as const,
  props: { dataKey, label: dataKey, options, ...extra },
});

// start → s-q (slug q, fields a, b) → L (static loop over a/b, template
// screen "trial" with field "answer") → c → end
function withLoopValues(flow: ExperimentFlow, values: any[]): ExperimentFlow {
  return {
    ...flow,
    nodes: flow.nodes.map((n) =>
      n.id === 'L' ? { ...n, props: { type: 'static', values } } : n,
    ) as ExperimentFlow['nodes'],
  };
}

function loopThenCompute(
  computations: any[],
  trialComponents: any[] = [numberField('answer')],
): ExperimentFlow {
  return {
    nodes: [
      start,
      makeScreen('s-q', 'q'),
      {
        id: 'L',
        type: 'loop',
        props: { type: 'static', values: ['x', 'y'] },
      },
      makeScreen('s-t', 'trial'),
      makeCompute('c', computations),
      end,
    ],
    edges: [
      seq('start', 's-q'),
      seq('s-q', 'L'),
      { type: 'loop-template', from: 'L', to: 's-t' },
      seq('L', 'c'),
      seq('c', 'end'),
    ],
    screens: [
      { slug: 'q', components: [numberField('a'), numberField('b')] },
      { slug: 'trial', components: trialComponents },
    ],
  };
}

describe('references in conditions outside branch nodes', () => {
  const conditional = (dataKey: `$${string}`) => ({
    componentFamily: 'control' as const,
    template: 'conditional' as const,
    props: {
      if: {
        type: 'simple' as const,
        operator: 'eq' as const,
        dataKey,
        value: 'y',
      },
      then: richText('shown'),
    },
  });

  it('accepts a conditional component reading a field of its own screen', () => {
    const flow = linear(
      [makeScreen('s-q', 'q')],
      [{ slug: 'q', components: [numberField('a'), conditional('$a')] }],
    );
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports a conditional component reading data that is never written', () => {
    const flow = linear(
      [makeScreen('s-q', 'q')],
      [{ slug: 'q', components: [conditional('$$nowhere.a')] }],
    );
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('reports a loop-aggregate where reading data that is never written', () => {
    const flow = loopThenCompute([
      {
        outputKey: 'n',
        formula: {
          type: 'loop-aggregate',
          loopId: 'L',
          op: 'count',
          where: {
            type: 'simple',
            operator: 'eq',
            dataKey: '@L.trial.answer',
            value: '$$nowhere.a',
          },
        },
      },
    ]);
    expect(codes(flow)).toContain('unavailable-reference');
  });
});

describe('references in every interpolated text prop', () => {
  const accordion = (title: string, body: string) => ({
    componentFamily: 'content' as const,
    template: 'accordion' as const,
    props: { title, body },
  });

  const onScreen = (component: any) =>
    linear(
      [makeScreen('s-q', 'q'), makeScreen('s-r', 'r')],
      [
        { slug: 'q', components: [numberField('a')] },
        { slug: 'r', components: [component] },
      ],
    );

  it('accepts available references in accordion title and body', () => {
    const flow = onScreen(accordion('{{$$q.a}}', 'Body {{$$q.a}}'));
    expect(validateExperiment(flow)).toEqual([]);
  });

  it.each([
    ['accordion title', accordion('{{$$nowhere.a}}', 'body')],
    ['accordion body', accordion('title', '{{$$nowhere.a}}')],
    [
      'labelTooltip',
      {
        ...numberField('b'),
        props: { ...numberField('b').props, labelTooltip: '{{$$nowhere.a}}' },
      },
    ],
    ['option label', radio('b', [{ label: '{{$$nowhere.a}}', value: '1' }])],
    [
      'option tooltip',
      radio('b', [{ label: 'One', value: '1', tooltip: '{{$$nowhere.a}}' }]),
    ],
    ['options reference', radio('b', '$$nowhere.list')],
    [
      'options source',
      radio('b', { source: '$$nowhere.list', labelKey: 'drugs' }),
    ],
  ])('reports an unavailable reference in the %s', (_where, component) => {
    expect(codes(onScreen(component))).toContain('unavailable-reference');
  });

  it('reports a bare $$ token in an accordion body', () => {
    const flow = onScreen(accordion('title', 'You said $$q.a'));
    expect(codes(flow)).toContain('unwrapped-token');
  });

  it('reports an options labelKey with no dictionary entries under it', () => {
    const flow = onScreen(radio('b', { source: '$$q.a', labelKey: 'drugs' }));
    expect(codes(flow)).toContain('unknown-dictionary-key');

    const defined = onScreen(
      radio('b', { source: '$$q.a', labelKey: 'drugs' }),
    );
    defined.dictionary = { es: { drugs: { lsd: 'LSD' } } };
    expect(codes(defined)).not.toContain('unknown-dictionary-key');
  });
});

describe('compute outputs inside their own node', () => {
  it('reports a $$ reference to an earlier output of the same node', () => {
    const flow = linear(
      [
        makeScreen('s-q', 'q'),
        makeCompute('c', [
          { outputKey: 'total', formula: { type: 'sum', inputs: ['$$q.a'] } },
          {
            outputKey: 'again',
            formula: { type: 'sum', inputs: ['$$c.total'] },
          },
        ]),
      ],
      [{ slug: 'q', components: [numberField('a')] }],
    );
    expect(codes(flow)).toContain('unavailable-reference');
  });

  it('accepts the same output through $', () => {
    const flow = linear(
      [
        makeScreen('s-q', 'q'),
        makeCompute('c', [
          { outputKey: 'total', formula: { type: 'sum', inputs: ['$$q.a'] } },
          { outputKey: 'again', formula: { type: 'sum', inputs: ['$total'] } },
        ]),
      ],
      [{ slug: 'q', components: [numberField('a')] }],
    );
    expect(validateExperiment(flow)).toEqual([]);
  });
});

describe('unwrapped tokens next to wrapped ones', () => {
  it('reports a bare $$ token even when the text also has a wrapped one', () => {
    const flow = linear(
      [makeScreen('s-q', 'q'), makeScreen('s-r', 'r')],
      [
        { slug: 'q', components: [numberField('a'), numberField('b')] },
        { slug: 'r', components: [richText('Hi {{$$q.a}}, $$q.b')] },
      ],
    );
    expect(codes(flow)).toContain('unwrapped-token');
  });
});

describe('iteration references name a real member', () => {
  const forEach = (inner: any) => ({
    componentFamily: 'control' as const,
    template: 'for-each' as const,
    props: {
      type: 'static' as const,
      values: ['x', 'y'],
      id: 'fe',
      component: inner,
    },
  });

  it('accepts @loop.value, @loop.value.prop and @loop.index', () => {
    const flow = withLoopValues(
      loopThenCompute(
        [],
        [richText('{{@L.value}} {{@L.value.name}} {{@L.index}}')],
      ),
      [{ name: 'x' }, { name: 'y' }],
    );
    expect(validateExperiment(flow)).toEqual([]);
  });

  describe('@loop.value.<prop> on a static loop', () => {
    const items = [
      { id: 'a', pro: ['p1'], meta: { tag: 't' } },
      { id: 'b', contra: ['c1'] },
    ];
    const onScreen = (text: string, values: any[] = items) =>
      withLoopValues(loopThenCompute([], [richText(text)]), values);

    it('accepts a property path that some item has', () => {
      expect(
        validateExperiment(
          onScreen('{{@L.value.pro}} {{@L.value.contra}} {{@L.value.meta.tag}}'),
        ),
      ).toEqual([]);
    });

    it('reports a property no item has', () => {
      expect(messages(onScreen('{{@L.value.pros}}'))).toContain(
        'Screen "trial" uses "@L.value.pros" but no item of loop "L" has "pros"',
      );
      expect(codes(onScreen('{{@L.value.meta.nope}}'))).toContain(
        'invalid-iteration-reference',
      );
    });

    it('reports a property of a string item', () => {
      expect(codes(onScreen('{{@L.value.name}}', ['x', 'y']))).toContain(
        'invalid-iteration-reference',
      );
    });

    it('reports it in a condition and in a dynamic loop source too', () => {
      const flow: ExperimentFlow = {
        nodes: [
          start,
          {
            id: 'L',
            type: 'loop',
            props: { type: 'static', values: items },
          },
          {
            id: 'b',
            type: 'branch',
            props: {
              name: 'b',
              branches: [
                {
                  id: 'has',
                  name: 'has',
                  config: { type: 'simple', operator: 'eq', dataKey: '@L.value.kind', value: 'x' },
                },
              ],
            },
          },
          { id: 'D', type: 'loop', props: { type: 'dynamic', dataKey: '@L.value.cons' } },
          makeScreen('s-t', 'trial'),
          end,
        ],
        edges: [
          seq('start', 'L'),
          { type: 'loop-template', from: 'L', to: 'b' },
          { type: 'branch-condition', from: 'b.has', to: 'D' },
          { type: 'branch-default', from: 'b', to: 'D' },
          { type: 'loop-template', from: 'D', to: 's-t' },
          seq('L', 'end'),
        ],
        screens: [{ slug: 'trial', components: [] }],
      };
      const found = messages(flow);
      expect(found).toContain(
        'Node "b" uses "@L.value.kind" but no item of loop "L" has "kind"',
      );
      expect(found).toContain(
        'Node "D" uses "@L.value.cons" but no item of loop "L" has "cons"',
      );
    });

    it('accepts any property of a dynamic loop item', () => {
      const flow: ExperimentFlow = {
        nodes: [
          start,
          { id: 'd', type: 'data', props: { name: 'd', data: { list: [] } } },
          { id: 'D', type: 'loop', props: { type: 'dynamic', dataKey: '$$d.list' } },
          makeScreen('s-t', 'trial'),
          end,
        ],
        edges: [
          seq('start', 'd'),
          seq('d', 'D'),
          { type: 'loop-template', from: 'D', to: 's-t' },
          seq('D', 'end'),
        ],
        screens: [{ slug: 'trial', components: [richText('{{@D.value.anything}}')] }],
      };
      expect(validateExperiment(flow)).toEqual([]);
    });
  });

  it('reports @loop.<anything else>', () => {
    const flow = loopThenCompute([], [richText('{{@L.answer}}')]);
    expect(codes(flow)).toContain('invalid-iteration-reference');
  });

  it('accepts #fe.value and #fe.index, and reports #fe.<anything else>', () => {
    const ok = linear(
      [makeScreen('s-q', 'q')],
      [
        {
          slug: 'q',
          components: [forEach(richText('{{#fe.value}} {{#fe.index}}'))],
        },
      ],
    );
    expect(validateExperiment(ok)).toEqual([]);

    const bad = linear(
      [makeScreen('s-q', 'q')],
      [{ slug: 'q', components: [forEach(richText('{{#fe.label}}'))] }],
    );
    expect(codes(bad)).toContain('invalid-iteration-reference');
  });

  it('accepts loop-aggregate fields collected in the loop template, and reports others', () => {
    const aggregate = (field: string) => [
      {
        outputKey: 'total',
        formula: { type: 'loop-aggregate', loopId: 'L', op: 'sum', field },
      },
    ];
    expect(
      validateExperiment(loopThenCompute(aggregate('@L.trial.answer'))),
    ).toEqual([]);
    expect(codes(loopThenCompute(aggregate('@L.trial.nope')))).toContain(
      'invalid-iteration-reference',
    );
  });
});

describe('data written twice in one run', () => {
  const qScreen = { slug: 'q', components: [numberField('a')] };

  function severityOf(flow: ExperimentFlow, code: string) {
    return validateExperiment(flow).find((e) => e.code === code)?.severity;
  }

  it('reports two screen nodes with the same slug at the same level', () => {
    const flow = linear([makeScreen('s1', 'q'), makeScreen('s2', 'q')], [qScreen]);
    expect(codes(flow)).toContain('data-overwrite');
  });

  it('reports a compute output that lands on a screen field', () => {
    const flow = linear(
      [
        makeScreen('s1', 'q'),
        makeCompute('q', [{ outputKey: 'a', formula: { type: 'sum', inputs: ['$$q.a'] } }]),
      ],
      [qScreen],
    );
    expect(codes(flow)).toContain('data-overwrite');
  });

  it('reports a data node key that lands on a screen field', () => {
    const flow = linear(
      [makeScreen('s1', 'q'), { id: 'q', type: 'data', props: { name: 'q', data: { a: 1 } } }],
      [qScreen],
    );
    expect(codes(flow)).toContain('data-overwrite');
  });

  it('warns when a compute node shares a screen namespace without overlapping keys', () => {
    const flow = linear(
      [
        makeScreen('s1', 'q'),
        makeCompute('q', [{ outputKey: 'total', formula: { type: 'sum', inputs: ['$$q.a'] } }]),
      ],
      [qScreen],
    );
    expect(codes(flow)).toContain('data-namespace-collision');
    expect(codes(flow)).not.toContain('data-overwrite');
    expect(severityOf(flow, 'data-namespace-collision')).toBe('warning');
  });

  it('accepts the same slug at different levels', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        { id: 'p', type: 'path', props: { name: 'p' } },
        makeScreen('s2', 'q'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'p'),
        { type: 'path-contains', from: 'p', to: 's2', order: 0 },
        seq('p', 'end'),
      ],
      screens: [qScreen],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('accepts the same slug on mutually exclusive branch arms', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeScreen('s1', 'q'),
        {
          id: 'b',
          type: 'branch',
          props: {
            name: 'b',
            branches: [
              {
                id: 'yes',
                name: 'yes',
                config: { type: 'simple', operator: 'eq', dataKey: '$$q.a', value: 1 },
              },
            ],
          },
        },
        makeScreen('sA', 'r'),
        makeScreen('sB', 'r'),
        end,
      ],
      edges: [
        seq('start', 's1'),
        seq('s1', 'b'),
        { type: 'branch-condition', from: 'b.yes', to: 'sA' },
        { type: 'branch-default', from: 'b', to: 'sB' },
        seq('sA', 'end'),
        seq('sB', 'end'),
      ],
      screens: [qScreen, { slug: 'r', components: [numberField('x')] }],
    };
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports randomized path children that write the same keys', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'p', type: 'path', props: { name: 'p', randomized: true } },
        makeScreen('s1', 'q'),
        makeScreen('s2', 'q'),
        end,
      ],
      edges: [
        seq('start', 'p'),
        { type: 'path-contains', from: 'p', to: 's1', order: 0 },
        { type: 'path-contains', from: 'p', to: 's2', order: 1 },
        seq('p', 'end'),
      ],
      screens: [qScreen],
    };
    expect(codes(flow)).toContain('data-overwrite');
  });

  it('reports a static loop whose values share an iteration key', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'L', type: 'loop', props: { type: 'static', values: ['x', 'x'] } },
        makeScreen('s1', 'q'),
        end,
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 's1' },
        seq('L', 'end'),
      ],
      screens: [qScreen],
    };
    expect(codes(flow)).toContain('data-overwrite');
  });
});

describe('loop-aggregate and collect-loop placement', () => {
  const count = { outputKey: 'n', formula: { type: 'loop-aggregate', loopId: 'L', op: 'count' } };
  const collect = (screen: string) => ({
    outputKey: 'all',
    formula: { type: 'collect-loop', loopId: 'L', screen },
  });

  it('accepts a compute that runs after its loop at the same level', () => {
    expect(validateExperiment(loopThenCompute([count, collect('trial')]))).toEqual([]);
  });

  it('reports a compute that runs before its loop', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        makeCompute('c', [count]),
        { id: 'L', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
        makeScreen('s-t', 'trial'),
        end,
      ],
      edges: [
        seq('start', 'c'),
        seq('c', 'L'),
        { type: 'loop-template', from: 'L', to: 's-t' },
        seq('L', 'end'),
      ],
      screens: [{ slug: 'trial', components: [numberField('answer')] }],
    };
    expect(codes(flow)).toContain('loop-not-completed');
  });

  it('reports a compute outside the path its loop ran in', () => {
    const flow: ExperimentFlow = {
      nodes: [
        start,
        { id: 'p', type: 'path', props: { name: 'p' } },
        { id: 'L', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
        makeScreen('s-t', 'trial'),
        makeCompute('c', [count]),
        end,
      ],
      edges: [
        seq('start', 'p'),
        { type: 'path-contains', from: 'p', to: 'L', order: 0 },
        { type: 'loop-template', from: 'L', to: 's-t' },
        seq('p', 'c'),
        seq('c', 'end'),
      ],
      screens: [{ slug: 'trial', components: [numberField('answer')] }],
    };
    expect(codes(flow)).toContain('loop-level-mismatch');
  });

  it('reports a collect-loop screen that is not in the loop template', () => {
    expect(codes(loopThenCompute([collect('nope')]))).toContain('unknown-loop-screen');
  });
});

describe('condition structure everywhere a condition is evaluated', () => {
  const emptyAnd = { type: 'and' as const, conditions: [] };

  it('reports an empty and/or in a conditional component', () => {
    const flow = linear(
      [makeScreen('s-q', 'q')],
      [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'control',
              template: 'conditional',
              props: { if: emptyAnd, then: richText('shown') },
            },
          ],
        },
      ],
    );
    expect(codes(flow)).toContain('condition-empty');
  });

  it.each([
    ['count where', { type: 'count', inputs: ['$$q.a'], where: emptyAnd }],
    [
      'conditional formula',
      { type: 'conditional', condition: { type: 'or', conditions: [] }, then: 1, else: 0 },
    ],
    [
      'loop-aggregate where',
      { type: 'loop-aggregate', loopId: 'L', op: 'count', where: emptyAnd },
    ],
  ])('reports an empty and/or in a %s', (_where, formula) => {
    const flow = loopThenCompute([{ outputKey: 'x', formula }]);
    expect(codes(flow)).toContain('condition-empty');
  });
});

describe('response dataKeys within one screen', () => {
  const button = (dataKey: string) => ({
    componentFamily: 'layout' as const,
    template: 'button' as const,
    props: { text: 'Go', payload: { dataKey, value: 1 } },
  });
  const conditional = (then: any, otherwise?: any) => ({
    componentFamily: 'control' as const,
    template: 'conditional' as const,
    props: {
      if: { type: 'simple' as const, operator: 'eq' as const, dataKey: '$a' as const, value: 1 },
      then,
      ...(otherwise ? { else: otherwise } : {}),
    },
  });
  const onScreen = (components: any[]) =>
    linear([makeScreen('s-q', 'q')], [{ slug: 'q', components }]);

  it('reports two response components with the same dataKey', () => {
    expect(codes(onScreen([numberField('a'), numberField('a')]))).toContain(
      'duplicate-data-key',
    );
  });

  it('accepts a button payload that overrides a response field', () => {
    expect(validateExperiment(onScreen([numberField('a'), button('a')]))).toEqual(
      [],
    );
  });

  it('reports a field inside a conditional that repeats a field outside it', () => {
    expect(
      codes(onScreen([numberField('a'), numberField('b'), conditional(numberField('b'))])),
    ).toContain('duplicate-data-key');
  });

  it('accepts the same dataKey on the two arms of one conditional', () => {
    const flow = onScreen([
      numberField('a'),
      conditional(numberField('b'), numberField('b')),
    ]);
    expect(validateExperiment(flow)).toEqual([]);
  });

  it('reports a static for-each whose iterations share a dataKey', () => {
    const forEach = (dataKey: string) => ({
      componentFamily: 'control' as const,
      template: 'for-each' as const,
      props: { type: 'static' as const, values: ['x', 'y'], id: 'fe', component: numberField(dataKey) },
    });
    expect(codes(onScreen([forEach('same')]))).toContain('duplicate-data-key');
    expect(validateExperiment(onScreen([forEach('v-{{#fe.value}}')]))).toEqual([]);
  });

  describe('inside a dynamic for-each', () => {
    // Its item count is only known at runtime, so a dataKey that does not
    // name the iteration writes the same key on every item.
    const dynamicForEach = (component: any) => ({
      componentFamily: 'control' as const,
      template: 'for-each' as const,
      props: { type: 'dynamic' as const, dataKey: '$$d.list' as const, id: 'fe', component },
    });
    const listed = (components: any[]) =>
      linear(
        [
          { id: 'd', type: 'data', props: { name: 'd', data: { list: ['x', 'y'] } } },
          makeScreen('s-q', 'q'),
        ],
        [{ slug: 'q', components }],
      );

    it('reports a response dataKey that does not reference the for-each', () => {
      expect(codes(listed([dynamicForEach(numberField('answer'))]))).toContain(
        'foreach-data-key-overwrite',
      );
    });

    it('reports it inside a conditional or a static for-each too', () => {
      const staticForEach = {
        componentFamily: 'control' as const,
        template: 'for-each' as const,
        props: { type: 'static' as const, values: ['a', 'b'], id: 'inner', component: numberField('v-{{#inner.value}}') },
      };
      expect(
        codes(listed([numberField('a'), dynamicForEach(conditional(numberField('answer')))])),
      ).toContain('foreach-data-key-overwrite');
      expect(codes(listed([dynamicForEach(staticForEach)]))).toContain(
        'foreach-data-key-overwrite',
      );
    });

    it('accepts a dataKey that references the for-each item or index', () => {
      expect(
        validateExperiment(listed([dynamicForEach(numberField('v-{{#fe.index}}'))])),
      ).toEqual([]);
      expect(
        validateExperiment(listed([dynamicForEach(numberField('v-{{#fe.value}}'))])),
      ).toEqual([]);
    });
  });
});

describe('fork weights', () => {
  function forkFlow(weights: Array<number | undefined>): ExperimentFlow {
    const forks = weights.map((weight, i) => ({ id: `f${i}`, name: `f${i}`, weight }));
    return {
      nodes: [
        start,
        { id: 'fork', type: 'fork', props: { name: 'fork', forks } },
        ...forks.map((f) => makeScreen(`s-${f.id}`, 'arm')),
        end,
      ],
      edges: [
        seq('start', 'fork'),
        ...forks.map((f) => ({ type: 'fork-edge' as const, from: `fork.${f.id}` as const, to: `s-${f.id}` })),
        ...forks.map((f) => seq(`s-${f.id}`, 'end')),
      ],
      screens: [{ slug: 'arm', components: [] }],
    };
  }

  it('accepts positive and omitted weights', () => {
    expect(validateExperiment(forkFlow([2, undefined]))).toEqual([]);
  });

  it.each([0, -1, NaN, Infinity])('reports weight %s', (weight) => {
    expect(codes(forkFlow([1, weight]))).toContain('invalid-fork-weight');
  });
});

describe('start node selection', () => {
  const withParam = (id: string, key: string, value: string) => ({
    id,
    type: 'start' as const,
    props: { name: id, param: { key, value } },
  });

  function startsFlow(starts: ExperimentFlow['nodes']): ExperimentFlow {
    return {
      nodes: [...starts, makeScreen('s1', 'welcome'), end],
      edges: [...starts.map((s) => seq(s.id, 's1')), seq('s1', 'end')],
      screens: [{ slug: 'welcome', components: [] }],
    };
  }

  it('accepts a default start followed by starts with distinct params', () => {
    const flow = startsFlow([
      start,
      withParam('a', 'condition', 'A'),
      withParam('b', 'condition', 'B'),
    ]);
    expect(validateExperiment(flow)).toEqual([]);
  });

  it.each([
    ['two starts with the same param', [withParam('a', 'c', 'A'), withParam('b', 'c', 'A')]],
    ['two starts without a param', [start, { ...start, id: 'start2' }]],
    ['a param-less start after a param start', [withParam('a', 'c', 'A'), start]],
    ['a start after a wildcard on the same key', [withParam('a', 'c', ''), withParam('b', 'c', 'B')]],
  ])('reports %s', (_case, starts) => {
    expect(codes(startsFlow(starts))).toContain('unreachable-start');
  });
});

describe('data node termination', () => {
  it('reports a top-level data node with no sequential edge', () => {
    const flow: ExperimentFlow = {
      nodes: [start, { id: 'd', type: 'data', props: { name: 'd', data: { x: 1 } } }, end],
      edges: [seq('start', 'd')],
    };
    expect(codes(flow)).toContain('missing-edge');
  });
});

describe('config shape', () => {
  const shapeCodes = (input: unknown) => validateExperiment(input as any).map((e) => e.code);

  it.each([
    ['a non-object config', 'nope'],
    ['nodes that are not an array', { nodes: {}, edges: [] }],
    [
      'a branch node without branches',
      linear([{ id: 'b', type: 'branch', props: { name: 'b' } } as any]),
    ],
    [
      'an edge without a target',
      { ...minimalFlow, edges: [...minimalFlow.edges, { type: 'sequential', from: 's1' }] },
    ],
    ['an unknown node type', linear([{ id: 'x', type: 'teleport' } as any])],
    [
      'a radio without options',
      linear([makeScreen('s-q', 'q')], [
        {
          slug: 'q',
          components: [
            { componentFamily: 'response', template: 'radio', props: { dataKey: 'a', label: 'A' } } as any,
          ],
        },
      ]),
    ],
    [
      'an unknown component template',
      linear([makeScreen('s-q', 'q')], [
        { slug: 'q', components: [{ componentFamily: 'content', template: 'marquee', props: {} } as any] },
      ]),
    ],
    [
      'a condition without a dataKey',
      linear([makeScreen('s-q', 'q')], [
        {
          slug: 'q',
          components: [
            {
              componentFamily: 'control',
              template: 'conditional',
              props: { if: { type: 'simple', operator: 'eq', value: 1 }, then: richText('x') },
            } as any,
          ],
        },
      ]),
    ],
    [
      'a loop-aggregate sum without a field',
      loopThenCompute([
        { outputKey: 'x', formula: { type: 'loop-aggregate', loopId: 'L', op: 'sum' } },
      ]),
    ],
  ])('reports %s as invalid-shape instead of throwing', (_case, input) => {
    expect(() => validateExperiment(input as any)).not.toThrow();
    expect(shapeCodes(input)).toContain('invalid-shape');
  });

  it('names where the shape is wrong', () => {
    const flow = linear([{ id: 'b', type: 'branch', props: { name: 'b' } } as any]);
    expect(messages(flow).join('\n')).toContain('nodes[1].props.branches');
  });

  it('ignores keys the model does not define', () => {
    const flow = { ...minimalFlow, editor: { zoom: 2 } } as ExperimentFlow;
    expect(validateExperiment(flow)).toEqual([]);
  });
});

describe('response component props', () => {
  const response = (template: string, props: object) => ({
    componentFamily: 'response' as const,
    template,
    props: { dataKey: 'a', label: 'A', ...props },
  });
  const onScreen = (component: any, extra: Partial<ExperimentFlow> = {}) =>
    linear([makeScreen('s-q', 'q')], [{ slug: 'q', components: [component] }], extra);
  const issues = (component: any, extra?: Partial<ExperimentFlow>) =>
    validateExperiment(onScreen(component, extra));
  const opts = (...values: string[]) => values.map((value) => ({ label: value, value }));

  it('accepts well-formed props', () => {
    for (const component of [
      response('slider', { min: 1, max: 7, defaultValue: 4 }),
      response('range-slider', { min: 0, max: 10, defaultValue: [2, 8] }),
      response('numeric-input', { min: 3, max: 3, defaultValue: 3 }),
      response('checkboxes', { options: opts('x', 'y', 'z'), min: 1, max: 3 }),
      response('text-input', { minLength: { value: 2 }, maxLength: { value: 5 }, pattern: { value: '^[a-z]+$' } }),
      response('likert-scale', { options: [{ value: '1' }, { value: '2' }] }),
    ]) {
      expect(issues(component)).toEqual([]);
    }
  });

  it.each([
    ['slider min above max', response('slider', { min: 5, max: 1 })],
    ['slider min equal to max', response('slider', { min: 5, max: 5 })],
    ['slider min above the default max', response('slider', { min: 200 })],
    ['range-slider min equal to max', response('range-slider', { min: 3, max: 3 })],
    ['numeric-input min above max', response('numeric-input', { min: 5, max: 1 })],
    ['checkboxes min above max', response('checkboxes', { options: opts('x', 'y', 'z'), min: 3, max: 2 })],
    ['text minLength above maxLength', response('text-area', { minLength: { value: 9 }, maxLength: { value: 3 } })],
  ])('reports invalid-range for %s', (_case, component) => {
    expect(issues(component).map((e) => e.code)).toContain('invalid-range');
  });

  it.each([
    ['slider', response('slider', { defaultValue: 150 })],
    ['numeric-input', response('numeric-input', { min: 0, max: 10, defaultValue: -1 })],
    ['range-slider', response('range-slider', { min: 0, max: 10, defaultValue: [2, 20] })],
  ])('warns when a %s default is out of range', (_case, component) => {
    const issue = issues(component).find((e) => e.code === 'default-out-of-range');
    expect(issue?.severity).toBe('warning');
  });

  it('reports a checkboxes min larger than its option count', () => {
    const component = response('checkboxes', { options: opts('x', 'y'), min: 3 });
    expect(issues(component).map((e) => e.code)).toContain('min-selection-exceeds-options');
  });

  it('warns about a checkboxes max larger than its option count', () => {
    const component = response('checkboxes', { options: opts('x', 'y'), max: 3 });
    const issue = issues(component).find((e) => e.code === 'max-selection-exceeds-options');
    expect(issue?.severity).toBe('warning');
  });

  it('reports a pattern that is not a valid regular expression', () => {
    const component = response('text-input', { pattern: { value: '([a-z' } });
    expect(issues(component).map((e) => e.code)).toContain('invalid-pattern');
  });

  it.each([
    ['radio', response('radio', { options: opts('x', 'x') }), {}],
    ['likert-scale', response('likert-scale', { options: [{ value: '1' }, { value: '1' }] }), {}],
    ['shared option set', response('dropdown', { options: '%set' }), { options: { set: opts('x', 'x') } }],
  ])('reports duplicate option values in a %s', (_case, component, extra) => {
    expect(issues(component, extra).map((e) => e.code)).toContain('duplicate-option-value');
  });

  it.each([
    ['radio', response('radio', { options: [] }), {}],
    ['shared option set', response('dropdown', { options: '%set' }), { options: { set: [] } }],
  ])('reports an empty option list in a %s', (_case, component, extra) => {
    expect(issues(component, extra).map((e) => e.code)).toContain('empty-options');
  });
});
