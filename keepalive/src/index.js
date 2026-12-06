// Pings the API's /health every 10 minutes (Render's free tier sleeps after 15 idle minutes).
export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(ping(env.TARGET_URL));
  },
};

async function ping(url) {
  const started = Date.now();
  try {
    const res = await fetch(url, { headers: { "User-Agent": "eden-keepalive" }, signal: AbortSignal.timeout(90_000) });
    console.log(`keepalive ${res.status} in ${Date.now() - started}ms`);
  } catch (err) {
    console.log(`keepalive failed after ${Date.now() - started}ms: ${err}`);
  }
}
