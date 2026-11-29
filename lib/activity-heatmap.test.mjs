import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCumulativeSeries,
  buildHeatmapGrid,
  buildWeeklySeries,
  intensityLevel,
  shiftDay,
} from "./activity-heatmap.ts";

test("buildHeatmapGrid produces 52 Monday-aligned weeks with adaptive levels and future flags", () => {
  const today = "2026-11-25"; // Wednesday
  const daily = [
    { day: "2026-11-25", count: 80 },
    { day: "2026-11-24", count: 40 },
    { day: "2026-11-23", count: 10 },
    { day: "2026-11-20", count: 65 },
  ];
  const grid = buildHeatmapGrid(daily, today, 52);
  assert.equal(grid.weeks.length, 52);
  assert.ok(grid.weeks.every((col) => col.length === 7));
  assert.equal(grid.maxCount, 80);
  assert.equal(grid.windowTotal, 195);
  assert.equal(grid.windowActiveDays, 4);

  const lastCol = grid.weeks[51];
  // 2026-11-25 is Wednesday (weekday 2)
  assert.equal(lastCol[0].day, "2026-11-23");
  assert.equal(lastCol[2].day, "2026-11-25");
  assert.equal(lastCol[2].level, 4);
  assert.equal(lastCol[2].inFuture, false);
  assert.equal(lastCol[3].day, "2026-11-26");
  assert.equal(lastCol[3].inFuture, true);
  assert.equal(lastCol[3].count, 0);
  assert.ok(grid.months.length >= 10);
});

test("buildWeeklySeries aggregates counts into weekly buckets", () => {
  const today = "2026-11-25";
  const daily = [
    { day: "2026-11-23", count: 12 },
    { day: "2026-11-25", count: 18 },
    { day: "2026-11-18", count: 25 },
  ];
  const weekly = buildWeeklySeries(daily, today, 12);
  assert.equal(weekly.length, 12);
  assert.equal(weekly[11].weekStart, "2026-11-23");
  assert.equal(weekly[11].count, 30);
  assert.equal(weekly[10].count, 25);
});

test("buildCumulativeSeries builds monotonic cumulative totals", () => {
  const today = "2026-11-25";
  const daily = [
    { day: "2026-11-20", count: 15 },
    { day: "2026-11-22", count: 25 },
    { day: "2026-11-25", count: 10 },
  ];
  const points = buildCumulativeSeries(daily, today);
  assert.equal(points[0].day, shiftDay(today, -29));
  assert.equal(points.at(-1).day, today);
  assert.equal(points.at(-1).cumulative, 50);
  for (let i = 1; i < points.length; i += 1) {
    assert.ok(points[i].cumulative >= points[i - 1].cumulative);
  }
});

test("intensityLevel scales smoothly for small and large maxima", () => {
  assert.equal(intensityLevel(0, 100), 0);
  assert.equal(intensityLevel(1, 3), 1);
  assert.equal(intensityLevel(3, 3), 3);
  assert.equal(intensityLevel(100, 100), 4);
  assert.equal(intensityLevel(20, 100), 1);
  assert.equal(intensityLevel(45, 100), 2);
  assert.equal(intensityLevel(70, 100), 3);
});
