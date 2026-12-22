// A "date played" is a calendar day, not a moment. The server sends it as
// midnight UTC, which every time zone west of the UK would show as the day
// before, so it is read as local midday instead. Real timestamps pass through.
export function toCalendarDate(value) {
  const day = /^(\d{4}-\d{2}-\d{2})(?:$|T00:00:00(?:\.0+)?Z$)/.exec(
    String(value),
  );
  return new Date(day ? `${day[1]}T12:00:00` : value);
}

/** Today on the user's phone as YYYY-MM-DD. */
export function todayDateString(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
