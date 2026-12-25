import test from "node:test";
import assert from "node:assert/strict";
import { distance } from "./shared.js";
import mysql from "mysql2/promise";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
test("great-circle kilometres and antimeridian", () => {
  assert.equal(distance([0, 0], [0, 0]), 0);
  assert.ok(Math.abs(distance([0, 0], [1, 0]) - 111.195) < 0.001);
  assert.ok(distance([0, 179.999], [0, -179.999]) < 0.23);
});
const env = process.env;
test(
  "attendee, organizer and admin workflows on a local development instance",
  { skip: env.TEST_LOCAL !== "yes" },
  async (t) => {
    const db = mysql.createPool({
      user: env.DB_USER || "navigator",
      database: env.DB_NAME || "eventnavigator",
      password: env.DB_PASSWORD,
      port: +env.DB_PORT,
      host: "127.0.0.1",
    });
    const tag = randomUUID(),
      title = "Test " + tag;
    t.after(async () => {
      await db.execute("DELETE FROM events WHERE title=?", [title]);
      await db.execute("DELETE FROM users WHERE email IN (?,?,?,?)", [
        tag + "@example.test",
        tag + "b@example.test",
        tag + "o@example.test",
        tag + "p@example.test",
      ]);
      await db.end();
    });
    function client() {
      let cookie = "";
      return async (path, method = "GET", body, status = 200) => {
        const r = await fetch(
          "http://127.0.0.1:" + (env.PORT || 4173) + "/api/" + path,
          {
            method,
            body: JSON.stringify(body),
            headers: {
              cookie,
              "Content-Type": "application/json",
              "X-EventNavigator": "1",
            },
          },
        );
        if (r.headers.has("set-cookie"))
          cookie = r.headers.get("set-cookie").split(";")[0];
        if (status === 0) return r.status;
        assert.equal(r.status, status, path + " " + method);
        if (r.headers.get("content-type").includes("pdf"))
          return Buffer.from(await r.arrayBuffer());
        return r.json();
      };
    }
    const a = client(),
      b = client(),
      admin = client();
    for (const [i, call] of [a, b].entries()) {
      await call("signup", "POST", {
        name: "Sample Attendee",
        email: tag + (i ? "b" : "") + "@example.test",
        password: tag,
        role: "attendee",
      });
      assert.equal((await call("events")).user.role, "attendee");
      await call("events", "POST", {}, 403);
    }
    await admin("login", "POST", {
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
    });
    const owner = client(),
      other = client(),
      guest = client();
    const signup = {
      name: "Organizer",
      password: tag,
      email: tag + "o@example.test",
    };
    await owner("signup", "POST", { ...signup, role: "admin" }, 400);
    await owner("signup", "POST", { ...signup, role: "organizer" });
    await other("signup", "POST", {
      ...signup,
      email: tag + "p@example.test",
      role: "organizer",
    });
    const event = {
      published: false,
      title,
      venue: "Hall",
      category: "Music",
      lat: 18,
      lng: 74,
      description: "Test",
      starts: Date.now() + 60000,
      capacity: 2,
    };
    const { id } = await owner("events", "POST", event, 201);
    const url = "events/" + id,
      reg = url + "/registration";
    const visible = async (call) =>
      (await call("events")).events.some((e) => e.id === id);
    for (const call of [guest, a, other])
      assert.equal(await visible(call), false);
    for (const call of [admin, owner]) assert.equal(await visible(call), true);
    await a(reg, "POST", {}, 404);
    await owner(url, "PUT", { ...event, capacity: 1 });
    await other(url + "/publish", "PUT", {}, 403);
    await owner(url + "/publish", "PUT", {});
    assert.equal(await visible(a), true);
    await other(url, "PUT", event, 403);
    await other(url, "DELETE", {}, 403);
    await other(url + "/roster", "GET", undefined, 403);
    await other(url + "/attendance/1", "PUT", {}, 403);
    await owner(reg, "POST", {}, 403);
    await admin(url, "PUT", { ...event, published: true, capacity: 1 });
    await owner(url, "PUT", { ...event, published: true, capacity: 1 });
    await a(reg, "POST");
    await a(reg, "DELETE");
    const result = await Promise.all([a, b].map((x) => x(reg, "POST", {}, 0)));
    assert.deepEqual([...result].sort(), [200, 409]);
    const attendee = result[0] === 200 ? a : b;
    await attendee(url + "/roster", "GET", undefined, 403);
    const [r] = await admin(url + "/roster");
    await admin(url + "/attendance/" + r.id, "PUT", {}, 400);
    await attendee(url + "/certificate", "GET", undefined, 403);
    await db.execute("UPDATE events SET starts=? WHERE id=? AND title=?", [
      Date.now() - 1000,
      id,
      title,
    ]);
    await owner(url + "/attendance/" + r.id, "PUT", {});
    const pdf = await attendee(url + "/certificate");
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
    if (env.PREVIEW === "yes") writeFileSync(".local/sample.pdf", pdf);
    await (attendee === a ? b : a)(url + "/certificate", "GET", undefined, 403);
    await attendee("logout", "POST");
    await attendee(url + "/certificate", "GET", undefined, 401);
  },
);
