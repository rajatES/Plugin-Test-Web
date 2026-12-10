import { call, tester } from "./_lib.js";

function plain(message, status) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function GET(request) {
  if (!tester(request)) {
    return plain("Sign in first.", 401);
  }
  const query = new URL(request.url).searchParams;
  const job = query.get("job") || "";
  const file = query.get("file") || "";
  if (!/^[\w-]{1,60}$/.test(job) || !/^[\w-]{1,80}\.png$/.test(file)) {
    return plain("Unknown picture.", 404);
  }
  try {
    const { url } = await call("image", { job_id: job, file }, 15000);
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) {
      return plain("This picture is no longer stored. Pictures are kept for 90 days.", 404);
    }
    const headers = { "Content-Type": "image/png", "Cache-Control": "private, max-age=2592000, immutable" };
    if (query.get("download")) {
      const name = /^[a-z0-9-]{1,80}\.png$/.test(query.get("name") || "") ? query.get("name") : file;
      headers["Content-Disposition"] = `attachment; filename="${name}"`;
    }
    return new Response(await r.arrayBuffer(), { headers });
  } catch {
    return plain("The picture could not be loaded. Try again.", 502);
  }
}
