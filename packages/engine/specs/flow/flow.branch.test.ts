import { describe, expect, it } from "vitest";
import { startExperiment, traverse } from "@experiment-hub/engine/flow";
import { ExperimentFlow } from "@experiment-hub/engine/types";
import { makeScreen, seq } from "../test-helpers";

describe("branch", () => {
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("screen-age", "age-screen"),
      {
        id: "branch-age",
        type: "branch",
        props: {
          name: "Age branch",
          branches: [
            {
              id: "minor",
              name: "Minor",
              config: {
                type: "simple",
                operator: "lt",
                value: 18,
                dataKey: "$$age-screen.age",
              },
            },
            {
              id: "adult",
              name: "Adult",
              config: {
                type: "simple",
                operator: "gte",
                value: 18,
                dataKey: "$$age-screen.age",
              },
            },
          ],
        },
      },
      makeScreen("screen-minor", "minor-screen"),
      makeScreen("screen-adult", "adult-screen"),
      makeScreen("screen-default", "default-screen"),
    ],
    edges: [
      seq("start", "screen-age"),
      seq("screen-age", "branch-age"),
      {
        type: "branch-condition",
        from: "branch-age.minor",
        to: "screen-minor",
      },
      {
        type: "branch-condition",
        from: "branch-age.adult",
        to: "screen-adult",
      },
      { type: "branch-default", from: "branch-age", to: "screen-default" },
    ],
  };

  it("follows the matching branch-condition edge", async () => {
    const step1 = await startExperiment(flow, "start");
    const step2 = await traverse(step1, { age: 15 }); // store + advance → branch → screen-minor
    expect((step2.state as any).node.id).toBe("screen-minor");
    expect(step2.context.branches?.["branch-age"]).toBe("minor");
  });

  it("follows a different branch based on data", async () => {
    const step1 = await startExperiment(flow, "start");
    const step2 = await traverse(step1, { age: 30 });
    expect((step2.state as any).node.id).toBe("screen-adult");
    expect(step2.context.branches?.["branch-age"]).toBe("adult");
  });

  it("falls back to branch-default when no condition matches", async () => {
    const step1 = await startExperiment(flow, "start");
    const step2 = await traverse(step1, { age: "not-a-number" });
    expect((step2.state as any).node.id).toBe("screen-default");
    expect(step2.context.branches?.["branch-age"]).toBe("default");
  });

  it("falls back to branch-default when data is missing entirely", async () => {
    const step1 = await startExperiment(flow, "start");
    const step2 = await traverse(step1, {});
    expect((step2.state as any).node.id).toBe("screen-default");
  });
});

describe("branch condition with a reference value", () => {
  // start → screen-q → branch (q.guess eq $$q.target → hit; q.score gt $$q.bar → high; default → miss)
  const flow: ExperimentFlow = {
    nodes: [
      { id: "start", type: "start" },
      makeScreen("screen-q", "q"),
      {
        id: "branch-ref",
        type: "branch",
        props: {
          name: "ref",
          branches: [
            {
              id: "hit",
              name: "hit",
              config: { type: "simple", operator: "eq", dataKey: "$$q.guess", value: "$$q.target" },
            },
            {
              id: "high",
              name: "high",
              config: { type: "simple", operator: "gt", dataKey: "$$q.score", value: "$$q.bar" },
            },
          ],
        },
      },
      makeScreen("screen-hit", "hit"),
      makeScreen("screen-high", "high"),
      makeScreen("screen-miss", "miss"),
    ],
    edges: [
      seq("start", "screen-q"),
      seq("screen-q", "branch-ref"),
      { type: "branch-condition", from: "branch-ref.hit", to: "screen-hit" },
      { type: "branch-condition", from: "branch-ref.high", to: "screen-high" },
      { type: "branch-default", from: "branch-ref", to: "screen-miss" },
    ],
  };

  const landOn = async (data: Record<string, unknown>) => {
    const step = await traverse(await startExperiment(flow, "start"), data);
    return (step.state as { node: { id: string } }).node.id;
  };

  it("compares against the referenced value, not the literal reference string", async () => {
    expect(await landOn({ guess: "blue", target: "blue" })).toBe("screen-hit");
    expect(await landOn({ score: 7, bar: 5 })).toBe("screen-high");
  });

  it("falls to the default when the referenced comparison is false", async () => {
    expect(await landOn({ guess: "red", target: "blue", score: 3, bar: 5 })).toBe("screen-miss");
  });

  it("records the winning arm in context.branches", async () => {
    const step = await traverse(await startExperiment(flow, "start"), { guess: "x", target: "x" });
    expect(step.context.branches?.["branch-ref"]).toBe("hit");
  });
});
