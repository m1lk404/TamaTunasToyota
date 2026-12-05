const pageLimit = 500;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return new Response("ok");
    if (url.pathname !== "/inventory" || request.method !== "GET") return new Response("Not found", { status: 404 });
    if (request.headers.get("authorization") !== `Bearer ${env.INVENTORY_TOKEN}`) {
      return json({ error: "unauthorized" }, 401);
    }

    const type = url.searchParams.get("type");
    if (type === "r2") {
      const options = { limit: pageLimit, include: ["customMetadata", "httpMetadata"] };
      const cursor = url.searchParams.get("cursor");
      if (cursor) options.cursor = cursor;
      const page = await env.REVIEW_PHOTOS.list(options);
      return json({
        accountId: env.INVENTORY_ACCOUNT_ID,
        bucketName: env.INVENTORY_BUCKET_NAME,
        objects: page.objects.map((object) => ({
          key: object.key,
          size: object.size,
          uploaded: object.uploaded instanceof Date ? object.uploaded.toISOString() : String(object.uploaded),
          httpMetadata: {
            contentType: object.httpMetadata?.contentType || "",
            cacheControl: object.httpMetadata?.cacheControl || "",
          },
          customMetadata: object.customMetadata || {},
        })),
        truncated: page.truncated,
        cursor: page.truncated ? page.cursor : null,
      });
    }

    if (type === "d1") {
      const afterId = url.searchParams.get("after") || "";
      const page = await env.REVIEWS_DB.prepare(`
        SELECT id, review_id, kind, status, object_key, content_type, byte_size
        FROM review_photos
        WHERE id > ?
        ORDER BY id
        LIMIT ?
      `).bind(afterId, pageLimit).all();
      return json({
        accountId: env.INVENTORY_ACCOUNT_ID,
        databaseId: env.INVENTORY_DATABASE_ID,
        rows: page.results || [],
      });
    }

    return json({ error: "invalid_inventory_type" }, 400);
  },
};
