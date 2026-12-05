import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet } from "../functions/api/catalog/index.js";

test("public catalog settings expose only approved public keys", async () => {
  let query;
  const response = await onRequestGet({
    request: new Request("https://showroom.example/api/catalog?resource=settings"),
    env: {
      dealertoyotabandungDB: {
        prepare(sql) {
          query = sql;
          return {
            async all() {
              return {
                results: [
                  { key: "sales", value_json: '{"phone":"123"}' },
                  { key: "site_meta", value_json: '{"title":"Showroom"}' },
                  { key: "internal_secret", value_json: '{"value":"private"}' },
                ],
              };
            },
          };
        },
      },
    },
  });
  assert.equal(response.status, 200);
  assert.match(query, /key IN \('sales', 'site_meta'\)/);
  assert.deepEqual((await response.json()).settings, {
    sales: { phone: "123" },
    site_meta: { title: "Showroom" },
  });
});
