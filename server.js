import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import mysql from "mysql2/promise";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import PDF from "pdfkit";
import { categories } from "./shared.js";
import { samples } from "./seed.js";
const env = process.env;
const db = mysql.createPool({
  host: env.DB_HOST || "127.0.0.1",
  port: Number(env.DB_PORT || 3306),
  database: env.DB_NAME || "eventnavigator",
  user: env.DB_USER || "navigator",
  password: env.DB_PASSWORD,
  connectionLimit: 8,
  serverPublicKey: env.DB_PUBLIC_KEY
    ? readFileSync(env.DB_PUBLIC_KEY)
    : undefined,
  ssl: env.DB_CA ? { ca: readFileSync(env.DB_CA) } : undefined,
});
const sql = async (q, p = [], cx = db) => (await cx.execute(q, p))[0];
for (const q of readFileSync("schema.sql", "utf8").split(";"))
  if (q.trim()) await sql(q);
// Upgrade existing installations without changing IDs, sessions or bookings.
const [roleColumn] = await sql("SHOW COLUMNS FROM users LIKE 'role'");
if (roleColumn.Type.includes("'student'")) {
  await sql(
    "ALTER TABLE users MODIFY role ENUM('student','admin','attendee','organizer') DEFAULT 'attendee'",
  );
  await sql(
    "UPDATE users SET role='attendee' WHERE role='student' OR role IS NULL",
  );
  await sql(
    "ALTER TABLE users MODIFY role ENUM('attendee','organizer','admin') NOT NULL DEFAULT 'attendee'",
  );
}
if (!(await sql("SHOW COLUMNS FROM events LIKE 'owner_id'")).length)
  await sql(
    "ALTER TABLE events ADD owner_id INT NULL, ADD published BOOLEAN NOT NULL DEFAULT TRUE, ADD FOREIGN KEY(owner_id) REFERENCES users(id)",
  );
const random = () => randomBytes(32).toString("hex");
const derive = async (p, s) =>
  (await promisify(scrypt)(p, s, 64)).toString("hex");
async function hash(p) {
  const salt = random().slice(0, 32);
  return salt + ":" + (await derive(p, salt));
}
if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD?.length >= 12) {
  const email = env.ADMIN_EMAIL.trim().toLowerCase();
  const [existing] = await sql("SELECT role FROM users WHERE email=?", [email]);
  if (!existing)
    await sql(
      "INSERT INTO users(name,email,password,role) VALUES('Administrator',?,?,'admin')",
      [email, await hash(env.ADMIN_PASSWORD)],
    );
  else if (existing.role !== "admin") throw Error("Admin email already in use");
}
const insert =
  "INSERT INTO events(title,category,venue,lat,lng,description,starts,capacity,owner_id,published) VALUES(?,?,?,?,?,?,?,?,?,?)";
if (
  env.SEED === "true" &&
  !(await sql("SELECT id FROM events LIMIT 1")).length
) {
  for (const [i, row] of samples.entries()) {
    const date = new Date(Date.now() + (i + 1) * 86400000);
    date.setUTCHours(i === 3 ? 1 : 13, 0, 0, 0);
    await sql(insert, [...row, date.getTime(), 40 + i * 10, null, true]);
  }
}
const app = express();
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "https://tile.openstreetmap.org"],
        "upgrade-insecure-requests": null,
      },
    },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    strictTransportSecurity: env.NODE_ENV === "production",
  }),
);
app.use(express.static("dist"), express.json({ limit: "20kb" }));
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { codeStatus: status });
}
function field(v, n) {
  check(
    typeof v === "string" && v.trim() && v.trim().length <= n,
    "Invalid or missing field",
  );
  return v.trim();
}
const cookie = {
  httpOnly: true,
  sameSite: "lax",
  secure: env.NODE_ENV === "production",
  path: "/",
};
app.use("/api", async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "GET")
    check(req.get("X-EventNavigator") === "1", "Missing request header", 403);
  req.token = createHash("sha256")
    .update(req.headers.cookie?.match(/(?:^|; )en=([a-f0-9]{64})/)?.[1] || "")
    .digest("hex");
  [req.user] = await sql(
    "SELECT id,name,email,role FROM users JOIN sessions ON uid=id WHERE token=? AND expires>?",
    [req.token, Date.now()],
  );
  next();
});
app.post(
  ["/api/login", "/api/signup"],
  rateLimit({
    windowMs: 600000,
    limit: 25,
    message: { error: "Please retry in ten minutes." },
  }),
  async (req, res) => {
    const { password: p, name } = req.body;
    const email = field(req.body.email, 180).toLowerCase();
    check(
      /^\S+@\S+\.\S+$/.test(email) &&
        typeof p === "string" &&
        p.length >= 8 &&
        p.length <= 128,
      "Enter a valid email and 8–128 character password.",
    );
    if (req.path.endsWith("signup")) {
      const { role } = req.body;
      check(
        ["attendee", "organizer"].includes(role),
        "Choose Attendee or Organizer.",
      );
      await sql("INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)", [
        field(name, 70),
        email,
        await hash(p),
        role,
      ]);
    }
    const [user] = await sql("SELECT * FROM users WHERE email=?", [email]);
    const [salt, key] = user?.password.split(":") || ["dummy", "0".repeat(128)];
    check(
      timingSafeEqual(Buffer.from(await derive(p, salt)), Buffer.from(key)) &&
        user,
      "Incorrect email or password.",
      401,
    );
    const token = random(),
      ttl = 86400000;
    await sql("DELETE FROM sessions WHERE expires<? OR token=?", [
      Date.now(),
      req.token,
    ]);
    await sql("INSERT INTO sessions VALUES(?,?,?)", [
      createHash("sha256").update(token).digest("hex"),
      user.id,
      Date.now() + ttl,
    ]);
    res.cookie("en", token, { ...cookie, maxAge: ttl }).json({ ok: true });
  },
);
app.get("/api/events", async (req, res) =>
  res.json({
    user: req.user || null,
    events: await sql(
      "SELECT e.*, (SELECT COUNT(*) FROM registrations WHERE eid=e.id) AS booked,r.uid AS joined,r.attended FROM events e LEFT JOIN registrations r ON r.eid=e.id AND r.uid=? WHERE e.published=1 OR e.owner_id=? OR ?=1 ORDER BY starts",
      [
        req.user?.id || 0,
        req.user?.id || 0,
        req.user?.role === "admin" ? 1 : 0,
      ],
    ),
  }),
);
app.use("/api", (req, res, next) => {
  check(req.user, "Please sign in.", 401);
  next();
});
app.post("/api/logout", async (req, res) => {
  await sql("DELETE FROM sessions WHERE token=?", [req.token]);
  res.clearCookie("en", cookie).json({ ok: true });
});
async function locked(id, work) {
  const cx = await db.getConnection();
  try {
    await cx.beginTransaction();
    const [event] = await sql(
      "SELECT * FROM events WHERE id=? FOR UPDATE",
      [id],
      cx,
    );
    check(event, "Event unavailable", 404);
    const [{ total }] = await sql(
      "SELECT COUNT(*) AS total FROM registrations WHERE eid=?",
      [id],
      cx,
    );
    await work(event, total, (q, p) => sql(q, p, cx));
    await cx.commit();
  } catch (e) {
    await cx.rollback();
    throw e;
  } finally {
    cx.release();
  }
}
app.route("/api/events/:id/registration").post(register).delete(register);
async function register(req, res) {
  check(req.user.role === "attendee", "Attendee account required", 403);
  await locked(req.params.id, async (e, total, run) => {
    check(e.published, "Event unavailable", 404);
    check(e.starts > Date.now(), "Registration closed", 409);
    if (req.method === "POST") {
      check(total < e.capacity, "Event full", 409);
      await run("INSERT INTO registrations(eid,uid) VALUES(?,?)", [
        e.id,
        req.user.id,
      ]);
    } else
      await run("DELETE FROM registrations WHERE eid=? AND uid=?", [
        e.id,
        req.user.id,
      ]);
  });
  res.json({ ok: true });
}
app.get("/api/events/:id/certificate", async (req, res) => {
  const [e] = await sql(
    "SELECT * FROM events JOIN registrations ON eid=id WHERE eid=? AND uid=? AND attended=1",
    [req.params.id, req.user.id],
  );
  check(e, "Attendance confirmation required", 403);
  const doc = new PDF({ layout: "landscape", size: "A4", margin: 0 });
  res.attachment("EventNavigator-" + e.id + ".pdf");
  doc.pipe(res);
  doc.lineWidth(3).rect(24, 24, 794, 547).stroke("#5944db");
  function line(t, y, size, color = "#192039") {
    doc.fontSize(size);
    while (doc.widthOfString(t) > 730) doc.fontSize(--size);
    doc.fillColor(color).text(t, 50, y, { width: 742, align: "center" });
  }
  line("EventNavigator", 78, 19, "#5944db");
  doc.font("Times-Bold");
  line("Certificate of Participation", 148, 48);
  doc.font("Helvetica");
  line("Awarded to", 235, 16);
  line(req.user.name, 272, 36, "#5944db");
  line("for participating in", 344, 16);
  line(e.title, 379, 29);
  line(
    new Date(e.starts).toLocaleDateString("en-IN", {
      dateStyle: "long",
      timeZone: "Asia/Kolkata",
    }),
    440,
    16,
  );
  line("EN-" + e.id + "-" + req.user.id, 510, 12);
  doc.end();
});
app.use("/api", (req, res, next) => {
  check(
    ["admin", "organizer"].includes(req.user.role),
    "Organizer or admin required",
    403,
  );
  next();
});
// Ownership is immutable. Check it before any event management operation.
app.param("id", async (req, res, next, id) => {
  if (!/^\d+$/.test(id)) return res.sendStatus(404);
  next();
});
app.use("/api/events/:id", async (req, res, next) => {
  const [event] = await sql("SELECT owner_id FROM events WHERE id=?", [
    req.params.id,
  ]);
  check(event, "Event unavailable", 404);
  check(
    req.user.role === "admin" || event.owner_id === req.user.id,
    "You can only manage your own events.",
    403,
  );
  next();
});
app.post("/api/events", save);
app.put("/api/events/:id", save);
async function save(req, res) {
  const { title, category, venue, lat, lng, description, starts, capacity } =
    req.body;
  check(
    categories.includes(category) &&
      Number.isFinite(lat) &&
      Math.abs(lat) <= 90 &&
      Number.isFinite(lng) &&
      Math.abs(lng) <= 180 &&
      Number.isInteger(capacity) &&
      capacity > 0 &&
      capacity <= 100000 &&
      Number.isSafeInteger(starts) &&
      starts > Date.now() &&
      starts < 8640000000000000,
    "Check date, location and capacity.",
  );
  const published = req.body.published;
  check(typeof published === "boolean", "Choose draft or published.");
  const values = [
    field(title, 90),
    category,
    field(venue, 120),
    lat,
    lng,
    field(description, 2000),
    starts,
    capacity,
  ];
  if (req.params.id)
    await locked(req.params.id, async (e, total, run) => {
      check(
        (!e.published || e.starts > Date.now()) && capacity >= total,
        "Event started or capacity below registrations.",
        409,
      );
      await run(
        "UPDATE events SET title=?,category=?,venue=?,lat=?,lng=?,description=?,starts=?,capacity=?,published=(published OR ?) WHERE id=?",
        [...values, published, e.id],
      );
    });
  else
    return res
      .status(201)
      .json({
        id: (await sql(insert, [...values, req.user.id, published])).insertId,
      });
  res.json({ ok: true });
}
app.put("/api/events/:id/publish", async (req, res) => {
  await locked(req.params.id, async (e, total, run) => {
    check(
      e.starts > Date.now(),
      "Set a future start time before publishing.",
      409,
    );
    await run("UPDATE events SET published=1 WHERE id=?", [e.id]);
  });
  res.json({ ok: true });
});
app.delete("/api/events/:id", async (req, res) => {
  await locked(req.params.id, async (e, total, run) => {
    check(!total, "Cannot delete an event with registrations.", 409);
    await run("DELETE FROM events WHERE id=?", [e.id]);
  });
  res.json({ ok: true });
});
app.get("/api/events/:id/roster", async (req, res) =>
  res.json(
    await sql(
      "SELECT id,name,email,attended FROM users JOIN registrations ON uid=id WHERE eid=?",
      [req.params.id],
    ),
  ),
);
app.put("/api/events/:id/attendance/:uid", async (req, res) => {
  const result = await sql(
    "UPDATE registrations JOIN events ON eid=id SET attended=1 WHERE eid=? AND uid=? AND starts<=?",
    [req.params.id, req.params.uid, Date.now()],
  );
  check(result.affectedRows, "Check-in opens at the start of the event.");
  res.json({ ok: true });
});
app.use((err, req, res, next) => {
  if (err.code === "ER_DUP_ENTRY")
    return res.status(409).json({ error: "Already registered." });
  if (!err.codeStatus) console.error(err.message);
  res.status(err.codeStatus || err.status || 500).json({
    error: err.codeStatus ? err.message : "Unable to process request.",
  });
});
app.listen(Number(env.PORT || 4173), env.HOST || "127.0.0.1", () =>
  console.log("EventNavigator ready"),
);
