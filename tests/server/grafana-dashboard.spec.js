// @vitest-environment node
import { createRequire } from "module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const dashboard = require("../../server/grafana-dashboard.json");
const { createServer } = require("../../server/createServer");

const TOKEN = "test-metrics-token";

const targets = dashboard.panels.flatMap((panel) =>
  panel.targets.map((target) => ({ panel: panel.title, ...target })),
);

/**
 * The metric names a PromQL query reads: every name followed by a label selector.
 * @param expr PromQL expression
 * @returns {string[]}
 */
const metricsIn = (expr) =>
  [...expr.matchAll(/([a-zA-Z_:][a-zA-Z0-9_:]*)\{/g)].map((match) => match[1]);

describe("grafana-dashboard.json", () => {
  let exported;

  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const relay = createServer({ tls: null, metricsToken: TOKEN });
    await new Promise((resolve) => relay.server.listen(0, resolve));
    try {
      const response = await fetch(
        `http://localhost:${relay.server.address().port}/metrics`,
        { headers: { Authorization: `Bearer ${TOKEN}` } },
      );
      const body = await response.text();
      exported = new Set(
        [...body.matchAll(/^# TYPE (\S+) /gm)].map((match) => match[1]),
      );
    } finally {
      await relay.close();
    }
  });

  afterAll(() => vi.restoreAllMocks());

  it("has panels with queries", () => {
    expect(dashboard.panels.length).toBeGreaterThan(0);
    dashboard.panels.forEach((panel) =>
      expect(panel.targets.length).toBeGreaterThan(0),
    );
  });

  it.each(targets)(
    "$panel: queries only metrics the server reports ($expr)",
    ({ expr }) => {
      const names = metricsIn(expr);
      expect(names.length).toBeGreaterThan(0);
      names.forEach((name) => expect(exported).toContain(name));
    },
  );

  it.each(targets)(
    "$panel: selects this server's metrics by its app label ($expr)",
    ({ expr }) => {
      const selectors = expr.match(/\{[^}]*\}/g);
      selectors.forEach((selector) =>
        expect(selector).toBe('{app="clocktower-online"}'),
      );
    },
  );

  it("shows player and game counts, traffic, terminated connections, CPU and memory", () => {
    const queried = new Set(targets.flatMap(({ expr }) => metricsIn(expr)));
    [
      "players_concurrent",
      "channels_concurrent",
      "messages_incoming",
      "messages_outgoing",
      "connection_terminated_host",
      "connection_terminated_spam",
      "connection_terminated_timeout",
      "connection_terminated_identity",
      "process_cpu_seconds_total",
      "process_resident_memory_bytes",
    ].forEach((name) => expect(queried).toContain(name));
  });

  it("lets the importer pick the Prometheus data source", () => {
    const [variable] = dashboard.templating.list;
    expect(variable).toMatchObject({ name: "datasource", type: "datasource" });
    expect(variable.query).toBe("prometheus");
    const datasources = [
      ...dashboard.panels.map((panel) => panel.datasource),
      ...targets.map((target) => target.datasource),
    ];
    datasources.forEach((datasource) =>
      expect(datasource).toEqual({ type: "prometheus", uid: "${datasource}" }),
    );
  });

  it("gives every panel a unique id and a place on the 24-column grid", () => {
    const ids = dashboard.panels.map((panel) => panel.id);
    expect(new Set(ids).size).toBe(ids.length);
    dashboard.panels.forEach(({ gridPos }) => {
      expect(gridPos.x + gridPos.w).toBeLessThanOrEqual(24);
      expect(gridPos.w).toBeGreaterThan(0);
      expect(gridPos.h).toBeGreaterThan(0);
    });
  });
});
