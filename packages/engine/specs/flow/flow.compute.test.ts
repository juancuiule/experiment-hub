import { describe, expect, it } from "vitest";
import { startExperiment, traverse } from "@experiment-hub/engine/flow";
import { ExperimentFlow } from "@experiment-hub/engine/types";
import { makeScreen, seq } from "../test-helpers";

function makeCompute(id: string, computations: any[]): ExperimentFlow["nodes"][0] {
  return { id, type: "compute" as const, props: { name: id, computations } };
}

function pathContains(from: string, to: string, order: number): ExperimentFlow["edges"][0] {
  return { type: "path-contains", from, to, order };
}

describe("compute node — sum formula", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("score", [
        { outputKey: "total", formula: { type: "sum", inputs: ["$$q.a", "$$q.b"] } },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "score"), seq("score", "s2")],
    screens: [
      { slug: "q", components: [] },
      { slug: "end", components: [] },
    ],
  };

  it("auto-traverses the compute node and stores sum under data[computeNodeId]", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { a: 3, b: 7 }); // s1 → compute → s2
    expect(step.context.data?.["score"]).toEqual({ total: 10 });
    expect((step.state as any).node.id).toBe("s2");
  });
});

describe("compute node — mean formula", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("avg", [
        { outputKey: "mean", formula: { type: "mean", inputs: ["$$q.a", "$$q.b", "$$q.c"] } },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "avg"), seq("avg", "s2")],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("stores the arithmetic mean", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { a: 2, b: 4, c: 6 });
    expect(step.context.data?.["avg"]?.mean).toBe(4);
  });
});

describe("compute node — min / max formulas", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("extremes", [
        { outputKey: "lo", formula: { type: "min", inputs: ["$$q.a", "$$q.b", "$$q.c"] } },
        { outputKey: "hi", formula: { type: "max", inputs: ["$$q.a", "$$q.b", "$$q.c"] } },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "extremes"), seq("extremes", "s2")],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("stores min and max", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { a: 1, b: 9, c: 5 });
    expect(step.context.data?.["extremes"]?.lo).toBe(1);
    expect(step.context.data?.["extremes"]?.hi).toBe(9);
  });
});

describe("compute node — count formula (no condition)", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("cnt", [
        { outputKey: "n", formula: { type: "count", inputs: ["$$q.a", "$$q.b", "$$q.c"] } },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "cnt"), seq("cnt", "s2")],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("counts non-null/non-empty values", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { a: 1, b: null, c: 5 });
    expect(step.context.data?.["cnt"]?.n).toBe(2);
  });
});

describe("compute node — count formula (with where)", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("cnt", [
        {
          outputKey: "highCount",
          formula: {
            type: "count",
            inputs: ["$$q.a", "$$q.b", "$$q.c"],
            where: { type: "simple", operator: "gte", dataKey: "@current" as any, value: 3 },
          },
        },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "cnt"), seq("cnt", "s2")],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("counts values satisfying the condition", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { a: 1, b: 4, c: 5 });
    expect(step.context.data?.["cnt"]?.highCount).toBe(2);
  });
});

describe("compute node — conditional formula", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("classify", [
        {
          outputKey: "severity",
          formula: {
            type: "conditional",
            condition: { type: "simple", operator: "gte", dataKey: "$$q.score", value: 10 },
            then: "high",
            else: "low",
          },
        },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "classify"), seq("classify", "s2")],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("stores 'high' when condition passes", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { score: 15 });
    expect(step.context.data?.["classify"]?.severity).toBe("high");
  });

  it("stores 'low' when condition fails", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { score: 5 });
    expect(step.context.data?.["classify"]?.severity).toBe("low");
  });
});

describe("compute node — lookup formula", () => {
  const table = [
    { when: 0,  then: "none" },
    { when: 5,  then: "mild" },
    { when: 10, then: "moderate" },
    { when: 15, then: "severe" },
  ];

  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("score", [
        { outputKey: "level", formula: { type: "lookup", input: "$$q.total", table, default: "unknown" } },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "score"), seq("score", "s2")],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("returns the matching floor entry", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { total: 12 });
    expect(step.context.data?.["score"]?.level).toBe("moderate");
  });

  it("returns default when no entry matches", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { total: -1 });
    expect(step.context.data?.["score"]?.level).toBe("unknown");
  });
});

describe("compute node — $-shorthand within-node references", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("score", [
        { outputKey: "total", formula: { type: "sum", inputs: ["$$q.a", "$$q.b"] } },
        {
          outputKey: "level",
          formula: {
            type: "conditional",
            condition: { type: "simple", operator: "gte", dataKey: "$total" as any, value: 10 },
            then: "high",
            else: "low",
          },
        },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "score"), seq("score", "s2")],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("later computations can reference earlier outputs via $", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { a: 6, b: 7 }); // total=13 → high
    expect(step.context.data?.["score"]?.total).toBe(13);
    expect(step.context.data?.["score"]?.level).toBe("high");
  });
});

describe("compute node — inside a path", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      { id: "path-q", type: "path", props: { name: "Questions" } },
      makeScreen("s1", "q"),
      makeCompute("score", [
        { outputKey: "total", formula: { type: "sum", inputs: ["$$path-q.q.a", "$$path-q.q.b"] } },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [
      seq("start", "path-q"),
      pathContains("path-q", "s1", 0),
      pathContains("path-q", "score", 1),
      seq("path-q", "s2"),
    ],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("stores compute output scoped under path-id.compute-id", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { a: 3, b: 4 }); // s1 done → score (auto) → path exits → s2
    expect(step.context.data?.["path-q"]?.["score"]).toEqual({ total: 7 });
    expect((step.state as any).node.id).toBe("s2");
  });
});

describe("compute node — end of path, no outgoing sequential edge", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      { id: "path-q", type: "path", props: { name: "Questions" } },
      makeScreen("s1", "q"),
      makeCompute("score", [
        { outputKey: "total", formula: { type: "sum", inputs: ["$$path-q.q.a"] } },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [
      seq("start", "path-q"),
      pathContains("path-q", "s1", 0),
      pathContains("path-q", "score", 1),
      seq("path-q", "s2"),
      // no seq edge from "score" — path handles continuation
    ],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("path exits normally when compute is the last child", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { a: 5 }); // s1 → score (auto, last path child) → path exits → s2
    expect((step.state as any).node.id).toBe("s2");
    expect(step.context.data?.["path-q"]?.["score"]).toEqual({ total: 5 });
  });
});

describe("compute node — sample formula (static inline pool)", () => {
  const pool = ["img1", "img2", "img3", "img4", "img5"];
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeCompute("pick", [
        { outputKey: "selected", formula: { type: "sample", input: pool, n: 3 } },
      ]),
      makeScreen("s1", "end"),
    ],
    edges: [seq("start", "pick"), seq("pick", "s1")],
    screens: [{ slug: "end", components: [] }],
  };

  it("returns exactly n items", async () => {
    const step = await startExperiment(flow, "start");
    expect(step.context.data?.["pick"]?.["selected"]).toHaveLength(3);
  });

  it("returns only items from the pool", async () => {
    const step = await startExperiment(flow, "start");
    const selected: string[] = step.context.data?.["pick"]?.["selected"];
    expect(selected.every((v) => pool.includes(v))).toBe(true);
  });

  it("returns unique items (no duplicates)", async () => {
    const step = await startExperiment(flow, "start");
    const selected: string[] = step.context.data?.["pick"]?.["selected"];
    expect(new Set(selected).size).toBe(selected.length);
  });

  it("returns full shuffled pool when n >= pool size", async () => {
    const bigNFlow: ExperimentFlow = {
      nodes: [
        { id: "start", type: "start" },
        makeCompute("pick", [
          { outputKey: "selected", formula: { type: "sample", input: pool, n: 10 } },
        ]),
        makeScreen("s1", "end"),
      ],
      edges: [seq("start", "pick"), seq("pick", "s1")],
      screens: [{ slug: "end", components: [] }],
    };
    const step = await startExperiment(bigNFlow, "start");
    const selected: string[] = step.context.data?.["pick"]?.["selected"];
    expect(selected).toHaveLength(pool.length);
    expect(selected.sort()).toEqual([...pool].sort());
  });
});

describe("compute node — sample formula (dynamic $$ pool)", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("setup", "setup"),
      makeCompute("pick", [
        { outputKey: "selected", formula: { type: "sample", input: "$$setup.images", n: 2 } },
      ]),
      makeScreen("s1", "end"),
    ],
    edges: [seq("start", "setup"), seq("setup", "pick"), seq("pick", "s1")],
    screens: [{ slug: "setup", components: [] }, { slug: "end", components: [] }],
  };

  it("reads pool from context via $$ reference", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { images: ["a", "b", "c", "d"] });
    const selected: string[] = step.context.data?.["pick"]?.["selected"];
    expect(selected).toHaveLength(2);
    expect(selected.every((v) => ["a", "b", "c", "d"].includes(v))).toBe(true);
  });

  it("returns [] when $$ reference does not resolve to an array", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, {}); // no images field
    expect(step.context.data?.["pick"]?.["selected"]).toEqual([]);
  });
});

describe("compute node — sample formula feeding a dynamic loop", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeCompute("pick", [
        {
          outputKey: "selected",
          formula: {
            type: "sample",
            input: ["img1", "img2", "img3", "img4", "img5"],
            n: 3,
          },
        },
      ]),
      {
        id: "loop-images",
        type: "loop",
        props: { type: "dynamic", dataKey: "$$pick.selected" },
      },
      makeScreen("screen-image", "image-screen"),
      makeScreen("screen-end", "end"),
    ],
    edges: [
      seq("start", "pick"),
      seq("pick", "loop-images"),
      { type: "loop-template", from: "loop-images", to: "screen-image" },
      seq("loop-images", "screen-end"),
    ],
    screens: [
      { slug: "image-screen", components: [] },
      { slug: "end", components: [] },
    ],
  };

  it("loops over the sampled items", async () => {
    const step = await startExperiment(flow, "start");
    expect(step.state.type).toBe("in-loop");
    expect(step.context.loops?.["loop-images"]?.order).toHaveLength(3);
  });

  it("iterates through all sampled items and exits to end", async () => {
    let step = await startExperiment(flow, "start");
    let iterations = 0;
    while (step.state.type === "in-loop") {
      iterations++;
      step = await traverse(step, { rated: true });
    }
    expect(iterations).toBe(3);
    expect((step.state as any).node.id).toBe("screen-end");
  });
});

describe("compute node — split formula (size mode)", () => {
  function splitFlow(input: any, prop: object): ExperimentFlow {
    return {
      nodes: [
        { id: "start", type: "start" },
        makeCompute("pages", [
          { outputKey: "bins", formula: { type: "split", input, ...prop } as any },
        ]),
        makeScreen("s1", "end"),
      ],
      edges: [seq("start", "pages"), seq("pages", "s1")],
      screens: [{ slug: "end", components: [] }],
    };
  }

  it("splits evenly into bins of N", async () => {
    const step = await startExperiment(
      splitFlow(["a", "b", "c", "d", "e", "f"], { mode: "size", n: 3 }),
      "start",
    );
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([
      ["a", "b", "c"],
      ["d", "e", "f"],
    ]);
  });

  it("puts the remainder in the final bin", async () => {
    const step = await startExperiment(
      splitFlow(["a", "b", "c", "d", "e", "f", "g"], { mode: "size", n: 3 }),
      "start",
    );
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([
      ["a", "b", "c"],
      ["d", "e", "f"],
      ["g"],
    ]);
  });

  it("returns a single bin when size exceeds length", async () => {
    const step = await startExperiment(splitFlow(["a", "b"], { mode: "size", n: 5 }), "start");
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([["a", "b"]]);
  });

  it("returns [] when the reference does not resolve to an array", async () => {
    const step = await startExperiment(splitFlow("$$missing.items" as any, { mode: "size", n: 3 }), "start");
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([]);
  });
});

describe("compute node — split formula (into mode)", () => {
  function splitFlow(input: any, prop: object): ExperimentFlow {
    return {
      nodes: [
        { id: "start", type: "start" },
        makeCompute("pages", [
          { outputKey: "bins", formula: { type: "split", input, ...prop } as any },
        ]),
        makeScreen("s1", "end"),
      ],
      edges: [seq("start", "pages"), seq("pages", "s1")],
      screens: [{ slug: "end", components: [] }],
    };
  }

  it("splits evenly into N bins", async () => {
    const step = await startExperiment(
      splitFlow(["a", "b", "c", "d", "e", "f"], { mode: "into", n: 3 }),
      "start",
    );
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
    ]);
  });

  it("lets the last bin absorb the remainder", async () => {
    const step = await startExperiment(
      splitFlow(["a", "b", "c", "d", "e", "f", "g"], { mode: "into", n: 3 }),
      "start",
    );
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e", "f", "g"],
    ]);
  });

  it("drops empty bins when N exceeds length (dynamic fallback)", async () => {
    const step = await startExperiment(splitFlow(["a", "b"], { mode: "into", n: 3 }), "start");
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([["a"], ["b"]]);
  });
});

describe("compute node — split formula (dynamic $$ input)", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("setup", "setup"),
      makeCompute("pages", [
        { outputKey: "bins", formula: { type: "split", input: "$$setup.items", mode: "size", n: 2 } as any },
      ]),
      makeScreen("s1", "end"),
    ],
    edges: [seq("start", "setup"), seq("setup", "pages"), seq("pages", "s1")],
    screens: [{ slug: "setup", components: [] }, { slug: "end", components: [] }],
  };

  it("reads the list from context via $$ reference", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { items: ["q1", "q2", "q3"] });
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([["q1", "q2"], ["q3"]]);
  });

  it("returns [] when the reference does not resolve to an array", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, {});
    expect(step.context.data?.["pages"]?.["bins"]).toEqual([]);
  });
});

describe("compute node — split formula feeding a dynamic loop", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeCompute("pages", [
        {
          outputKey: "bins",
          formula: { type: "split", input: ["q1", "q2", "q3", "q4", "q5"], mode: "size", n: 2 } as any,
        },
      ]),
      {
        id: "loop-pages",
        type: "loop",
        props: { type: "dynamic", dataKey: "$$pages.bins" },
      },
      makeScreen("screen-page", "page-screen"),
      makeScreen("screen-end", "end"),
    ],
    edges: [
      seq("start", "pages"),
      seq("pages", "loop-pages"),
      { type: "loop-template", from: "loop-pages", to: "screen-page" },
      seq("loop-pages", "screen-end"),
    ],
    screens: [
      { slug: "page-screen", components: [] },
      { slug: "end", components: [] },
    ],
  };

  it("loops once per bin", async () => {
    const step = await startExperiment(flow, "start");
    expect(step.state.type).toBe("in-loop");
    expect(step.context.loops?.["loop-pages"]?.order).toHaveLength(3);
  });
});

describe("compute node — sample formula (object pool)", () => {
  const pool = [
    { id: "a", label: "Alpha" },
    { id: "b", label: "Beta" },
    { id: "c", label: "Gamma" },
  ];

  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeCompute("pick", [
        { outputKey: "items", formula: { type: "sample", input: pool, n: 2 } },
      ]),
      makeScreen("s1", "end"),
    ],
    edges: [seq("start", "pick"), seq("pick", "s1")],
    screens: [{ slug: "end", components: [] }],
  };

  it("returns exactly n object items", async () => {
    const step = await startExperiment(flow, "start");
    expect(step.context.data?.["pick"]?.["items"]).toHaveLength(2);
  });

  it("returns only items from the pool", async () => {
    const step = await startExperiment(flow, "start");
    const selected: typeof pool = step.context.data?.["pick"]?.["items"];
    expect(selected.every((v) => pool.some((p) => p.id === v.id))).toBe(true);
  });

  it("returns unique items (no duplicates)", async () => {
    const step = await startExperiment(flow, "start");
    const selected: typeof pool = step.context.data?.["pick"]?.["items"];
    const ids = selected.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("compute node — condition values that reference data", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("s1", "q"),
      makeCompute("score", [
        {
          outputKey: "passed",
          formula: {
            type: "conditional",
            condition: { type: "simple", operator: "gte", dataKey: "$$q.score", value: "$$q.bar" },
            then: "yes",
            else: "no",
          },
        },
        {
          outputKey: "above",
          formula: {
            type: "count",
            inputs: ["$$q.a", "$$q.b", "$$q.c"],
            where: { type: "simple", operator: "gte", dataKey: "@current" as any, value: "$$q.bar" },
          },
        },
      ]),
      makeScreen("s2", "end"),
    ],
    edges: [seq("start", "s1"), seq("s1", "score"), seq("score", "s2")],
    screens: [{ slug: "q", components: [] }, { slug: "end", components: [] }],
  };

  it("conditional compares against the referenced value", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { score: 12, bar: 10, a: 0, b: 0, c: 0 });
    expect(step.context.data?.["score"]?.passed).toBe("yes");

    step = await startExperiment(flow, "start");
    step = await traverse(step, { score: 8, bar: 10, a: 0, b: 0, c: 0 });
    expect(step.context.data?.["score"]?.passed).toBe("no");
  });

  it("count.where compares each input against the referenced value", async () => {
    let step = await startExperiment(flow, "start");
    step = await traverse(step, { score: 0, bar: 5, a: 4, b: 5, c: 9 });
    expect(step.context.data?.["score"]?.above).toBe(2);
  });
});
