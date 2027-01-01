// Runs every 4 minutes and hits /health, which keeps Render awake (it sleeps after 15 idle minutes).
// It deliberately does NOT touch the database: Neon pauses after 5 idle minutes, and holding it awake
// all work day used most of the free plan's 100 compute-hours/month. The first click after a pause
// waits about a second while Neon wakes up.
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(ping(env.TARGET_URL));
  },
};

async function ping(url) {
  const started = Date.now();
  try {
    const res = await fetch(url, { headers: { "User-Agent": "eden-keepalive" }, signal: AbortSignal.timeout(90_000) });
    console.log(`keepalive ${url} ${res.status} in ${Date.now() - started}ms`);
  } catch (err) {
    console.log(`keepalive ${url} failed after ${Date.now() - started}ms: ${err}`);
  }
}
