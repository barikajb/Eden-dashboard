// Runs every 4 minutes.
//  * Work hours (Mon–Fri, 8am–8pm Eastern): hits /health/db, which keeps both Render AND the Neon
//    database awake (Neon pauses after 5 idle minutes; waking it adds a second or more to the next click).
//  * Other times: hits /health only, which keeps Render awake (it sleeps after 15 idle minutes)
//    but lets Neon pause, so the free plan's 100 compute-hours/month aren't burned overnight.
export default {
  async scheduled(event, env, ctx) {
    const url = isWorkHours(new Date(event.scheduledTime)) ? env.DB_URL : env.TARGET_URL;
    ctx.waitUntil(ping(url));
  },
};

function isWorkHours(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const weekday = parts.find((p) => p.type === "weekday").value;
  const hour = Number(parts.find((p) => p.type === "hour").value);
  return !["Sat", "Sun"].includes(weekday) && hour >= 8 && hour < 20;
}

async function ping(url) {
  const started = Date.now();
  try {
    const res = await fetch(url, { headers: { "User-Agent": "eden-keepalive" }, signal: AbortSignal.timeout(90_000) });
    console.log(`keepalive ${url} ${res.status} in ${Date.now() - started}ms`);
  } catch (err) {
    console.log(`keepalive ${url} failed after ${Date.now() - started}ms: ${err}`);
  }
}
