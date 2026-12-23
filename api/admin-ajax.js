import { call, json, tester } from "./_lib.js";

const TEXT_FIELDS = ["kicker", "headline", "headline_accent", "subhead", "caption", "alt"];

function ok(data) {
  return json({ success: true, data });
}

function fail(message, status = 200) {
  return json({ success: false, data: { message } }, status);
}

function list(value) {
  return String(value || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
}

function numbers(value) {
  try {
    const xs = JSON.parse(String(value || "[]"));
    return Array.isArray(xs) ? xs.filter((x) => Number.isInteger(x) && x >= 0 && x < 400).slice(0, 8) : [];
  } catch {
    return [];
  }
}

function log(event, fields) {
  console.log(JSON.stringify({ event, ...fields }));
}

export async function POST(request) {
  const who = tester(request);
  if (!who) {
    return fail("Your tester session has ended. Reload the page and sign in again.", 401);
  }
  let form;
  try {
    form = await request.formData();
  } catch {
    return fail("Bad request.", 400);
  }
  const action = String(form.get("action") || "").replace(/^stats_enhancer_/, "");
  const postId = String(form.get("post_id") || "draft").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60) || "draft";
  const jobId = String(form.get("job_id") || "");
  const addonId = String(form.get("addon_id") || "");
  try {
    if (action === "start") {
      const content = String(form.get("content") || "");
      if (!content.replace(/<[^>]*>/g, "").trim()) {
        return fail("The article is empty.");
      }
      const date = String(form.get("date") || "");
      let photo = null;
      try {
        photo = JSON.parse(String(form.get("photo") || "null"));
      } catch {
        photo = null;
      }
      const r = await call("start", {
        title: String(form.get("title") || "").slice(0, 300),
        content: content.slice(0, 200000),
        date: /^\d{4}-\d{2}-\d{2}/.test(date) ? date : new Date().toISOString().slice(0, 10),
        categories: list(form.get("categories")),
        tags: list(form.get("tags")),
        post_id: `test-${postId}`,
        site: "stats-enhancer-test-site",
        user: who,
        focus: String(form.get("focus") || "").slice(0, 2000),
        photo: photo && typeof photo.url === "string" ? { url: photo.url.slice(0, 500), caption: String(photo.caption || "").slice(0, 800) } : null,
        fresh: Boolean(form.get("fresh")),
      }, 30000);
      if (!r.job_id) {
        return fail(r.error || "The service did not start a job.");
      }
      log("start", { tester: who, job: r.job_id, reused: Boolean(r.reused), post: postId });
      return ok({ job_id: r.job_id, reused: Boolean(r.reused) });
    }
    if (action === "status") {
      if (!jobId) {
        return fail("No job.");
      }
      return ok(await call("status", { job_id: jobId }, 20000));
    }
    if (action === "render") {
      let text = {};
      try {
        text = JSON.parse(String(form.get("text") || "{}"));
      } catch {
        text = {};
      }
      const clean = {};
      for (const k of TEXT_FIELDS) {
        if (typeof text[k] === "string") {
          clean[k] = text[k].slice(0, 400);
        }
      }
      log("render", { tester: who, job: jobId, addon: addonId });
      return ok(await call("render", { job_id: jobId, addon_id: addonId, text: clean }, 55000));
    }
    if (action === "insert_image") {
      const st = await call("status", { job_id: jobId }, 20000);
      const addon = (st.addons || []).find((a) => a.id === addonId);
      if (!addon) {
        return fail("That add-on is no longer available. Run the tool again.");
      }
      const img = addon.image || {};
      const key = /^img\/([\w-]+)\/([\w-]+\.png)$/.exec(img.key || "");
      if (!key) {
        return fail("This add-on has no downloadable image.");
      }
      const url = `/api/image?job=${key[1]}&file=${key[2]}`;
      log(form.get("copy") ? "copy" : "insert", { tester: who, job: jobId, addon: addonId, template: addon.template });
      return ok({ id: Date.now() % 1000000, url, full: url, width: img.width || null, height: img.height || null });
    }
    if (action === "download_image") {
      const st = await call("status", { job_id: jobId }, 20000);
      const addon = (st.addons || []).find((a) => a.id === addonId);
      if (!addon) {
        return fail("That graphic is no longer available. Run the tool again.");
      }
      const img = addon.image || {};
      const key = /^img\/([\w-]+)\/([\w-]+\.png)$/.exec(img.key || "");
      if (!key) {
        return fail("This graphic has no picture to download.");
      }
      const text = addon.text || {};
      const words = [text.headline, text.headline_accent].filter(Boolean).join(" ") || text.kicker || addon.template || "graphic";
      const slug = String(words).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "graphic";
      // Ends in the picture's own name (stats-enhancer-<type>-<id>-<hash>.png): the site knows a graphic by it and measures it.
      const name = `${slug}-${key[2]}`;
      log("download", { tester: who, job: jobId, addon: addonId, template: addon.template });
      return ok({ url: `/api/image?job=${key[1]}&file=${key[2]}&download=1&name=${encodeURIComponent(name)}`, name });
    }
    if (action === "play" || action === "play_undo" || action === "play_make") {
      if (!jobId) {
        return fail("No job.");
      }
      const payload = { job_id: jobId };
      if (action === "play_make") {
        payload.addon_id = addonId;
        payload.format = String(form.get("format") || "").slice(0, 20);
        payload.request = String(form.get("request") || "").slice(0, 1200);
        payload.source = String(form.get("source") || "").slice(0, 10);
        payload.user = who;
        payload.client_key = String(form.get("client_key") || "").replace(/[^\w-]/g, "").slice(0, 40);
        log(action, { tester: who, job: jobId, addon: addonId, format: payload.format, request: payload.request, source: payload.source });
      } else {
        payload.id = addonId;
      }
      return ok(await call(action, payload, 30000));
    }
    if (action === "play_publish" || action === "image_publish") {
      if (!jobId) {
        return fail("No job.");
      }
      log(action, { tester: who, job: jobId, addon: addonId });
      return ok(await call(action, { job_id: jobId, [action === "play_publish" ? "id" : "addon_id"]: addonId }, 55000));
    }
    if (action === "line") {
      if (!jobId) {
        return fail("No job.");
      }
      log(action, { tester: who, job: jobId, line: addonId });
      return ok(await call(action, { job_id: jobId, id: addonId.slice(0, 40) }, 55000));
    }
    if (action === "edit" || action === "story") {
      if (!jobId) {
        return fail("No job.");
      }
      const raw = String(form.get("change") || "{}");
      if (raw.length > 60000) {
        return fail("That is too much to change at once.");
      }
      let change = {};
      try {
        change = JSON.parse(raw);
      } catch {
        change = {};
      }
      if (!change || typeof change !== "object" || Array.isArray(change)) {
        change = {};
      }
      log(action, { tester: who, job: jobId, addon: addonId, parts: Object.keys(change) });
      return ok(await call(action, action === "edit" ? { job_id: jobId, addon_id: addonId, change } : { job_id: jobId, change }, 55000));
    }
    if (action === "story_ask") {
      if (!jobId) {
        return fail("No job.");
      }
      const request = String(form.get("request") || "").slice(0, 1200);
      log(action, { tester: who, job: jobId, request });
      return ok(await call(action, { job_id: jobId, request, user: who, client_key: String(form.get("client_key") || "").replace(/[^\w-]/g, "").slice(0, 40) }, 30000));
    }
    if (action === "revise" || action === "more" || action === "undo" || action === "task") {
      if (!jobId) {
        return fail("No job.");
      }
      const payload = { job_id: jobId };
      if (action === "revise" || action === "undo") {
        payload.addon_id = addonId;
      }
      if (action === "revise" || action === "more") {
        payload.request = String(form.get("request") || "").slice(0, 1200);
        payload.user = who;
        payload.source = String(form.get("source") || "").slice(0, 10);
        payload.blocks = numbers(form.get("blocks"));
        payload.client_key = String(form.get("client_key") || "").replace(/[^\w-]/g, "").slice(0, 40);
        log(action, { tester: who, job: jobId, addon: addonId, request: payload.request, source: payload.source, blocks: payload.blocks });
      }
      if (action === "task") {
        payload.task_id = String(form.get("task_id") || "").slice(0, 40);
      }
      return ok(await call(action, payload, 30000));
    }
    if (action === "log_insert") {
      log("insert", { tester: who, job: jobId, addon: addonId, template: String(form.get("template") || "") });
      return ok({});
    }
    return fail("Unknown action.", 400);
  } catch (e) {
    log("error", { tester: who, action, job: jobId, message: String(e.message || e).slice(0, 300) });
    return fail(e.message || "Request failed.");
  }
}
