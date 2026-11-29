export type DailyActivity = {
  day: string;
  count: number;
};

export type UserActivityPayload = {
  today: string;
  totalAttempts: number;
  peakDayCount: number;
  peakDay: string | null;
  activeDays: number;
  longestStreak: number;
  currentStreak: number;
  daily: DailyActivity[];
};

export type HeatmapCell = {
  day: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  inFuture: boolean;
  weekday: number; // 0 = Monday .. 6 = Sunday
};

export type MonthMarker = {
  weekIndex: number;
  label: string;
};

export type HeatmapGrid = {
  weeks: HeatmapCell[][];
  months: MonthMarker[];
  maxCount: number;
  windowTotal: number;
  windowActiveDays: number;
};

export type WeeklyBucket = {
  weekStart: string;
  weekEnd: string;
  label: string;
  count: number;
};

export type CumulativePoint = {
  day: string;
  count: number;
  cumulative: number;
};

const DAY_MS = 86_400_000;

function parseDayUTC(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function formatDayUTC(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function shiftDay(day: string, deltaDays: number): string {
  return formatDayUTC(parseDayUTC(day) + deltaDays * DAY_MS);
}

/** 0 = Monday .. 6 = Sunday */
function mondayWeekday(day: string): number {
  const dow = new Date(parseDayUTC(day)).getUTCDay();
  return (dow + 6) % 7;
}

export function intensityLevel(count: number, maxCount: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (maxCount <= 4) return Math.min(4, count) as 1 | 2 | 3 | 4;
  const ratio = count / maxCount;
  if (ratio <= 0.22) return 1;
  if (ratio <= 0.48) return 2;
  if (ratio <= 0.76) return 3;
  return 4;
}

export function buildHeatmapGrid(daily: readonly DailyActivity[], today: string, weekCount = 52): HeatmapGrid {
  const counts = new Map<string, number>();
  for (const item of daily) {
    if (item.count > 0) counts.set(item.day, (counts.get(item.day) || 0) + item.count);
  }
  const todayWeekday = mondayWeekday(today);
  const currentWeekMonday = shiftDay(today, -todayWeekday);
  const startMonday = shiftDay(currentWeekMonday, -(weekCount - 1) * 7);

  let maxCount = 0;
  let windowTotal = 0;
  let windowActiveDays = 0;
  const rawWeeks: { day: string; count: number; inFuture: boolean; weekday: number }[][] = [];
  const months: MonthMarker[] = [];
  let lastMonth = "";

  for (let w = 0; w < weekCount; w += 1) {
    const col: { day: string; count: number; inFuture: boolean; weekday: number }[] = [];
    for (let d = 0; d < 7; d += 1) {
      const day = shiftDay(startMonday, w * 7 + d);
      const inFuture = day > today;
      const count = inFuture ? 0 : (counts.get(day) || 0);
      if (count > 0) {
        windowTotal += count;
        windowActiveDays += 1;
        if (count > maxCount) maxCount = count;
      }
      col.push({ day, count, inFuture, weekday: d });
    }
    rawWeeks.push(col);
    const monthKey = col[0].day.slice(0, 7);
    const monthNumber = Number(col[0].day.slice(5, 7));
    if (monthKey !== lastMonth) {
      if (!months.length || w - months[months.length - 1].weekIndex >= 3) {
        months.push({ weekIndex: w, label: `${monthNumber}月` });
      }
      lastMonth = monthKey;
    }
  }

  const weeks: HeatmapCell[][] = rawWeeks.map((col) =>
    col.map((cell) => ({
      ...cell,
      level: cell.inFuture ? 0 : intensityLevel(cell.count, maxCount),
    })),
  );

  return { weeks, months, maxCount, windowTotal, windowActiveDays };
}

export function buildWeeklySeries(daily: readonly DailyActivity[], today: string, weekCount = 26): WeeklyBucket[] {
  const counts = new Map<string, number>();
  for (const item of daily) {
    if (item.count > 0) counts.set(item.day, (counts.get(item.day) || 0) + item.count);
  }
  const todayWeekday = mondayWeekday(today);
  const currentWeekMonday = shiftDay(today, -todayWeekday);
  const startMonday = shiftDay(currentWeekMonday, -(weekCount - 1) * 7);

  const buckets: WeeklyBucket[] = [];
  for (let w = 0; w < weekCount; w += 1) {
    const weekStart = shiftDay(startMonday, w * 7);
    const weekEnd = shiftDay(weekStart, 6);
    let total = 0;
    for (let d = 0; d < 7; d += 1) {
      const day = shiftDay(weekStart, d);
      if (day <= today) total += counts.get(day) || 0;
    }
    const label = `${Number(weekStart.slice(5, 7))}/${Number(weekStart.slice(8, 10))}`;
    buckets.push({ weekStart, weekEnd, label, count: total });
  }
  return buckets;
}

export function buildCumulativeSeries(daily: readonly DailyActivity[], today: string): CumulativePoint[] {
  const sorted = [...daily]
    .filter((item) => item.count > 0 && item.day <= today)
    .sort((a, b) => a.day.localeCompare(b.day));
  const counts = new Map<string, number>();
  for (const item of sorted) counts.set(item.day, (counts.get(item.day) || 0) + item.count);

  const earliestActive = sorted[0]?.day;
  const defaultStart = shiftDay(today, -29);
  const minWindow = shiftDay(today, -364);
  const startDay = earliestActive
    ? (earliestActive < minWindow ? minWindow : earliestActive < defaultStart ? earliestActive : defaultStart)
    : defaultStart;

  // Baseline cumulative count before startDay (if user has > 1 year history)
  let running = 0;
  for (const item of sorted) {
    if (item.day < startDay) running += item.count;
  }

  const points: CumulativePoint[] = [];
  const totalDays = Math.max(1, Math.round((parseDayUTC(today) - parseDayUTC(startDay)) / DAY_MS) + 1);
  for (let i = 0; i < totalDays; i += 1) {
    const day = shiftDay(startDay, i);
    const count = counts.get(day) || 0;
    running += count;
    points.push({ day, count, cumulative: running });
  }
  return points;
}

const WEEKDAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export function formatChineseDateWithWeekday(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${y}年${m}月${d}日（${WEEKDAY_NAMES[mondayWeekday(day)]}）`;
}

export function formatShortDate(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${m}月${d}日`;
}
