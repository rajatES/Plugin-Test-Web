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
  const id = query.get("id") || "";
  if (!/^[\w-]{1,60}$/.test(job) || !/^W\d{1,3}$/.test(id)) {
    return plain("Unknown widget.", 404);
  }
  try {
    const { html } = await call("play", { job_id: job, id }, 20000);
    if (!html) {
      return plain("This widget is no longer stored. Widgets are kept for 90 days.", 404);
    }
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, max-age=300",
        "Content-Security-Policy": "frame-ancestors 'self'",
      },
    });
  } catch {
    return plain("This widget could not be loaded. Try again.", 502);
  }
}
