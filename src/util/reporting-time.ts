const calendar = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Amsterdam",
  year: "numeric",
  month: "2-digit",
  timeZoneName: "longOffset",
});

export const toUtcIsoString = (timestamp: string) =>
  `${timestamp.replace(" ", "T")}Z`;

export const toSqliteTimestamp = (date: Date) =>
  date.toISOString().slice(0, 19).replace("T", " ");

export function getReportingMonthStart(year: number, month: number) {
  const date = new Date(Date.UTC(year, month, 1));
  const offset = calendar
    .formatToParts(date)
    .find((part) => part.type === "timeZoneName")!
    .value.replace("GMT", "");
  return new Date(`${date.toISOString().slice(0, 10)}T00:00:00${offset}`);
}

export function getReportingPeriod(now = new Date()) {
  const parts = calendar.formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")!.value);
  const month = Number(parts.find((part) => part.type === "month")!.value) - 1;
  return { year, month, startOfYear: getReportingMonthStart(year, 0), now };
}

const dayFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Amsterdam",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const reportingDay = (timestamp: string) =>
  dayFormatter.format(new Date(toUtcIsoString(timestamp)));

export function dayOfYear(timestamp: string) {
  const day = reportingDay(timestamp);
  // Compare calendar dates without counting DST as an extra or missing hour.
  return (
    (Date.parse(day) - Date.parse(day.slice(0, 4) + "-01-01")) / 86_400_000 + 1
  );
}
