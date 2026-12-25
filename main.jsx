import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "@fontsource-variable/inter";
import {
  Compass,
  MapPin,
  Search,
  LocateFixed,
  X,
  ArrowUpRight,
  CalendarDays,
  Ticket,
  Navigation,
  Plus,
  LogOut,
  ArrowDownUp,
  Bookmark,
  MapPinned,
  ChevronDown,
  Radius,
} from "lucide-react";
import { categories, distance } from "./shared";
import "./style.css";
const pune = [18.5204, 73.8567];
const colors = [
  "#5247d5",
  "#e04476",
  "#df6925",
  "#168667",
  "#3178cd",
  "#9353c2",
];
const color = (e) => colors[categories.indexOf(e.category)];
const date = (e) =>
  new Date(e.starts).toLocaleString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const km = (d) => (d < 1 ? Math.round(d * 1000) + " m" : d.toFixed(1) + " km");
async function api(path, method = "GET", body) {
  const res = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json", "X-EventNavigator": "1" },
    body: JSON.stringify(body),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
function MapView({ items, origin, pick, onPick, open, focus }) {
  const el = useRef(),
    map = useRef();
  useEffect(() => {
    const m = (map.current = L.map(el.current, {
      zoomControl: false,
      worldCopyJump: true,
    }).setView(origin, 13));
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    L.control.zoom({ position: "bottomright" }).addTo(m);
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
    };
  }, []);
  useEffect(() => {
    const m = map.current,
      layer = L.layerGroup().addTo(m);
    if (
      pick &&
      !items.length &&
      origin.every((v) => v !== "" && Number.isFinite(+v))
    )
      m.panTo(origin);
    L.marker(origin, {
      icon: L.divIcon({ className: "dot", iconSize: [19, 19] }),
    })
      .addTo(layer)
      .bindTooltip("Distance origin");
    items.forEach((e, i) => {
      const label = document.createElement("span");
      label.textContent = e.title + " · " + km(e.d);
      L.marker([e.lat, e.lng], {
        icon: L.divIcon({
          className: "pin",
          html: '<b style="background:' + color(e) + '">' + (i + 1) + "</b>",
          iconSize: [36, 36],
          iconAnchor: [18, 36],
        }),
      })
        .addTo(layer)
        .bindTooltip(label)
        .on("click", () => open(e));
    });
    if (!pick)
      m.fitBounds([origin, ...items.map((e) => [e.lat, e.lng])], {
        padding: [50, 58],
        maxZoom: 14,
      });
    if (pick) m.on("click", onPick);
    return () => {
      m.removeLayer(layer);
      if (pick) m.off("click", onPick);
    };
  }, [
    origin,
    pick,
    items.map((e) => [e.id, e.lat, e.lng, e.title, e.category]).join("|"),
    focus,
  ]);
  return <div className="map" ref={el} />;
}
function Poster({ event: e }) {
  const n = categories.indexOf(e.category);
  return (
    <svg
      className="poster"
      viewBox="0 0 110 120"
      aria-hidden="true"
      style={{
        background: [
          "#242064",
          "#491533",
          "#ffb86b",
          "#153e35",
          "#144682",
          "#582389",
        ][n],
      }}
    >
      {Array.from({ length: 17 }, (_, i) =>
        n === 1 ? (
          <path
            key={i}
            d={
              "M-5 " +
              (i * 6 + 2) +
              " Q25 " +
              (115 - i * 4) +
              " 54 " +
              (58 + i * 4) +
              " T120 " +
              i * 5
            }
            fill="none"
            stroke={i % 3 ? "#ff6688" : "#ffc476"}
            strokeWidth="3"
          />
        ) : n === 2 ? (
          <ellipse
            key={i}
            cx={i % 2 ? 22 : 88}
            cy={i * 9}
            rx="35"
            ry="20"
            transform={"rotate(" + i * 24 + " 55 60)"}
            fill={["#e34c2e", "#fff0bd", "#233b80", "#ff9281"][i % 4]}
          />
        ) : (
          <rect
            key={i}
            x={8 + i * 2.6}
            y={13 + i * 2.6}
            width={94 - i * 5.2}
            height={94 - i * 5.2}
            rx={n === 3 ? 40 : 4}
            transform={"rotate(" + (i * 7 + n * 20) + " 55 60)"}
            stroke={n === 3 ? "#c8f762" : i % 2 ? "#9da5ff" : "#6eeaf7"}
            strokeWidth="2"
            fill="none"
          />
        ),
      )}
    </svg>
  );
}
function App() {
  const [data, set] = useState({ events: [], user: null }),
    [view, go] = useState("Explore"),
    [modal, show] = useState(""),
    [id, select] = useState(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const [origin, loc] = useState(pune),
    [where, label] = useState("Pune, India"),
    [pick, picking] = useState(false),
    [focus, refit] = useState(0),
    [q, search] = useState(""),
    [cat, category] = useState("All categories"),
    [radius, range] = useState("Any distance"),
    [sort, order] = useState("Soonest"),
    [roster, list] = useState([]),
    [coords, position] = useState(pune);
  const { events, user } = data,
    admin = user?.role === "admin",
    manager = admin || user?.role === "organizer",
    canManage = (e) => admin || (manager && e.owner_id === user.id),
    manage = manager && view === "Manage";
  const all = events.map((e) => ({
    ...e,
    d: distance(origin, [e.lat, e.lng]),
  }));
  const current = all.find((e) => e.id === id);
  const items = all
    .filter(
      (e) =>
        (manage
          ? canManage(e)
          : e.published &&
            (view === "My events" ? e.joined : e.starts > Date.now())) &&
        [e.title, e.venue, e.category]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()) &&
        (cat === "All categories" || cat === e.category) &&
        (!parseFloat(radius) || e.d <= parseFloat(radius)),
    )
    .sort((a, b) => (sort === "Nearest" ? a.d - b.d : a.starts - b.starts));
  function reset() {
    search("");
    category("All categories");
    range("Any distance");
    order("Soonest");
  }
  function tab(v) {
    go(v);
    reset();
    picking(false);
  }
  function dialog(m) {
    warn("");
    show(m);
  }
  function open(e) {
    select(e.id);
    dialog("details");
  }
  async function run(fn) {
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const refresh = async () => {
    const result = await api("events");
    set(result);
    return result.user;
  };
  useEffect(() => {
    run(refresh);
    const key = (e) => {
      if (e.key === "Escape") {
        dialog("");
        picking(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  function locate() {
    dialog("");
    if (!navigator.geolocation)
      return warn("Location unavailable. Choose a point on the map.");
    warn("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        loc([c.latitude, c.longitude]);
        label("My location");
        order("Nearest");
        warn("");
      },
      () =>
        warn(
          "Could not get your location. Click the location menu to choose a map point.",
        ),
      { timeout: 12000, enableHighAccuracy: true },
    );
  }
  function mutate(url, method = "POST", body, after = () => dialog("")) {
    run(async () => {
      await api(url, method, body);
      const account = await refresh();
      after(account);
    });
  }
  function edit(e) {
    select(e?.id);
    position(e ? [e.lat, e.lng] : origin);
    dialog("editor");
  }
  const route = "events/" + id;
  const loadRoster = async () => {
    list(await api(route + "/roster"));
    dialog("roster");
  };
  function save(ev) {
    ev.preventDefault();
    const b = Object.fromEntries(new FormData(ev.target));
    mutate(
      id ? route : "events",
      id ? "PUT" : "POST",
      {
        ...b,
        published:
          !!current?.published || ev.nativeEvent.submitter?.value === "publish",
        starts: new Date(b.starts).getTime(),
        capacity: +b.capacity,
        lat: +coords[0],
        lng: +coords[1],
      },
      () => {
        reset();
        dialog("");
      },
    );
  }
  const message = error && (
    <aside role="alert">
      {error}
      <button onClick={() => warn("")}>
        <X size={16} />
      </button>
    </aside>
  );
  return (
    <>
      <header>
        <button className="brand" onClick={() => tab("Explore")}>
          <span>
            <Navigation fill="white" />
          </span>
          EventNavigator
        </button>
        <nav>
          {["Explore", manager ? "Manage" : "My events"].map((v, i) => (
            <button
              key={v}
              className={view === v ? "active" : ""}
              onClick={() =>
                i && !user ? (select(null), dialog("login")) : tab(v)
              }
            >
              {i ? <Ticket /> : <Compass />}
              {v}
            </button>
          ))}
        </nav>
        <div className="account">
          <button onClick={() => dialog("location")}>
            <MapPin />
            {where}
            <ChevronDown size={15} />
          </button>
          {user ? (
            <>
              <strong>
                {user.name.split(" ")[0]}
                <span className="role">{user.role}</span>
              </strong>
              <button
                title="Sign out"
                onClick={() =>
                  mutate("logout", "POST", undefined, () => tab("Explore"))
                }
              >
                <LogOut />
              </button>
            </>
          ) : (
            <>
              {" "}
              <button
                className="join"
                onClick={() => {
                  select(null);
                  dialog("signup");
                }}
              >
                Sign up
              </button>
              <button
                className="primary"
                onClick={() => {
                  select(null);
                  dialog("login");
                }}
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </header>
      <main>
        <section className="heading">
          <h1>
            {manage
              ? admin
                ? "Manage all events"
                : "My organized events"
              : view === "Explore"
                ? "Discover events"
                : "My events"}
          </h1>
          {manage ? (
            <button className="primary" onClick={() => edit()}>
              <Plus />
              Create event
            </button>
          ) : (
            <button className="location" onClick={locate}>
              <LocateFixed />
              Use my location
            </button>
          )}
        </section>
        <section className="filters">
          <label className="search">
            <Search />
            <input
              placeholder="Search events or venues"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {[
            [cat, category, ["All categories", ...categories], <Bookmark />],
            [
              radius,
              range,
              [
                "Any distance",
                "1 km",
                "2 km",
                "5 km",
                "10 km",
                "25 km",
                "50 km",
              ],
              <Radius />,
            ],
          ].map(([v, f, arr, icon]) => (
            <label key={arr[0]}>
              {icon}
              <select
                aria-label={arr[0]}
                value={v}
                onChange={(e) => f(e.target.value)}
              >
                {arr.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <ChevronDown />
            </label>
          ))}
        </section>
        {!modal && message}
        <div className={"split " + (pick ? "picking" : "")}>
          <section className="results">
            <div className="count">
              <b>
                {items.length} event{items.length === 1 ? "" : "s"}
              </b>
              <label>
                <ArrowDownUp />
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(e) => order(e.target.value)}
                >
                  <option>Soonest</option>
                  <option>Nearest</option>
                </select>
                <ChevronDown />
              </label>
            </div>
            {items.map((e, i) => (
              <button className="card" key={e.id} onClick={() => open(e)}>
                <Poster event={e} />
                <div>
                  <small style={{ color: color(e) }}>
                    {e.category}{" "}
                    {manage && (
                      <span className={e.published ? "live" : "draft"}>
                        {e.published ? "Published" : "Draft"}
                      </span>
                    )}{" "}
                    {e.joined ? " · Registered" : ""}
                  </small>
                  <h3>{e.title}</h3>
                  <p>
                    <CalendarDays />
                    {date(e)}
                  </p>
                  <p>
                    <MapPin />
                    {e.venue}
                  </p>
                </div>
                <div className="end">
                  <b style={{ background: color(e) }}>{i + 1}</b>
                  <strong>{km(e.d)}</strong>
                </div>
              </button>
            ))}
            {!items.length && (
              <div className="empty">
                {busy ? "Loading…" : "No matching events."}
                <button
                  onClick={() => {
                    reset();
                    go("Explore");
                  }}
                >
                  Explore all events
                </button>
              </div>
            )}
          </section>
          <section className="canvas">
            <MapView
              {...{ items, origin, pick, open, focus }}
              onPick={({ latlng: p }) => {
                loc([p.lat, p.lng]);
                label("Custom location");
                order("Nearest");
                picking(false);
              }}
            />
            <button
              className="float"
              onClick={() => (pick ? picking(false) : refit(focus + 1))}
            >
              <MapPinned />
              {pick ? "Tap map to set location · Cancel" : "Fit all events"}
            </button>
            <span className="legend">
              <i />
              {where} · Straight-line distances
            </span>
          </section>
        </div>
      </main>
      {modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) dialog("");
          }}
        >
          <section role="dialog" aria-modal="true" className="panel">
            <button
              className="close"
              aria-label="Close"
              onClick={() => dialog("")}
            >
              <X />
            </button>
            {modal === "location" && (
              <>
                <h2>Distance from</h2>
                <button className="primary" onClick={locate}>
                  <LocateFixed />
                  Use my location
                </button>
                <button
                  onClick={() => {
                    dialog("");
                    picking(true);
                  }}
                >
                  Choose on map
                </button>
                <button
                  onClick={() => {
                    loc(pune);
                    label("Pune, India");
                    dialog("");
                  }}
                >
                  Pune, India
                </button>
              </>
            )}
            {["login", "signup"].includes(modal) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  mutate(
                    modal,
                    "POST",
                    Object.fromEntries(new FormData(e.target)),
                    (account) => {
                      if (account.role !== "attendee") {
                        tab("Manage");
                        dialog("");
                      } else {
                        tab("Explore");
                        dialog(id ? "details" : "");
                      }
                    },
                  );
                }}
              >
                <h2>{modal === "login" ? "Sign in" : "Create your account"}</h2>
                {modal === "signup" && (
                  <>
                    <fieldset className="roles">
                      <legend>Who are you?</legend>
                      <label>
                        <input
                          type="radio"
                          name="role"
                          value="attendee"
                          required
                        />
                        <span>
                          <Ticket />
                          Attendee
                        </span>
                        <p>Find nearby events and register.</p>
                      </label>
                      <label>
                        <input
                          type="radio"
                          name="role"
                          value="organizer"
                          required
                        />
                        <span>
                          <CalendarDays />
                          Organizer
                        </span>
                        <p>Create events and manage attendance.</p>
                      </label>
                    </fieldset>
                    <label>
                      Full name
                      <input required name="name" maxLength="70" />
                    </label>
                  </>
                )}
                <label>
                  Email
                  <input required type="email" name="email" />
                </label>
                <label>
                  Password
                  <input
                    required
                    type="password"
                    minLength="8"
                    maxLength="128"
                    name="password"
                  />
                </label>
                <button disabled={busy} className="primary">
                  {modal === "login" ? "Sign in" : "Sign up"}
                </button>
                <button
                  type="button"
                  onClick={() => dialog(modal === "login" ? "signup" : "login")}
                >
                  {modal === "login"
                    ? "Create an account"
                    : "Already registered? Sign in"}
                </button>
              </form>
            )}
            {modal === "details" && current && (
              <>
                <small>{current.category}</small>
                <h2>{current.title}</h2>
                <p>{current.description}</p>
                <p>
                  <CalendarDays />
                  {date(current)}
                </p>
                <p>
                  <MapPin />
                  {current.venue} · {km(current.d)}
                </p>
                <a
                  href={
                    "https://www.google.com/maps/dir/?api=1&destination=" +
                    current.lat +
                    "," +
                    current.lng
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  Get directions <ArrowUpRight />
                </a>
                <p>
                  {current.booked} / {current.capacity} spots taken
                </p>
                {canManage(current) ? (
                  <>
                    {!current.published ? (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => mutate(route + "/publish", "PUT", {})}
                      >
                        Publish event
                      </button>
                    ) : (
                      <button
                        className="primary"
                        onClick={() => run(loadRoster)}
                      >
                        Attendance & registrations
                      </button>
                    )}
                    {(!current.published || current.starts > Date.now()) && (
                      <button onClick={() => edit(current)}>Edit event</button>
                    )}
                    <button
                      disabled={!!current.booked}
                      onClick={() =>
                        confirm("Delete this event?") && mutate(route, "DELETE")
                      }
                    >
                      Delete event
                    </button>
                  </>
                ) : manager ? (
                  <p>Sign in as an attendee to register.</p>
                ) : current.attended ? (
                  <a href={"/api/" + route + "/certificate"}>
                    Download certificate
                  </a>
                ) : current.starts <= Date.now() ? (
                  <p>
                    {current.joined
                      ? "Awaiting attendance confirmation"
                      : "Registration closed"}
                  </p>
                ) : (
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      (!current.joined && current.booked >= current.capacity)
                    }
                    onClick={() =>
                      user
                        ? mutate(
                            route + "/registration",
                            current.joined ? "DELETE" : "POST",
                            undefined,
                            () => dialog("details"),
                          )
                        : dialog("login")
                    }
                  >
                    {current.joined
                      ? "Cancel registration"
                      : current.booked >= current.capacity
                        ? "Event full"
                        : user
                          ? "Register for event"
                          : "Sign in to register"}
                  </button>
                )}
              </>
            )}
            {modal === "roster" && (
              <>
                <h2>Attendance</h2>
                {!roster.length && "No registrations yet."}
                {roster.map((r) => (
                  <div key={r.id}>
                    <p>
                      {r.name} · {r.email}
                    </p>
                    <button
                      disabled={
                        busy || !!r.attended || current.starts > Date.now()
                      }
                      onClick={() =>
                        mutate(route + "/attendance/" + r.id, "PUT", {}, () =>
                          run(loadRoster),
                        )
                      }
                    >
                      {r.attended
                        ? "Certificate available"
                        : current.starts > Date.now()
                          ? "Check-in opens at event start"
                          : "Mark attended"}
                    </button>
                  </div>
                ))}
              </>
            )}
            {modal === "editor" && (
              <form onSubmit={save}>
                <h2>{id ? "Edit" : "Create"} event</h2>
                {["title", "venue", "description", "starts", "capacity"].map(
                  (k) => (
                    <label key={k}>
                      {k === "starts" ? "Start (local time)" : k}
                      <input
                        name={k}
                        required
                        type={
                          k === "starts"
                            ? "datetime-local"
                            : k === "capacity"
                              ? "number"
                              : "text"
                        }
                        defaultValue={
                          current && k === "starts"
                            ? new Date(
                                current.starts -
                                  new Date(current.starts).getTimezoneOffset() *
                                    60000,
                              )
                                .toISOString()
                                .slice(0, 16)
                            : current?.[k]
                        }
                      />
                    </label>
                  ),
                )}
                <select name="category" defaultValue={current?.category}>
                  {categories.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                Tap the venue on the map
                <MapView
                  origin={coords}
                  pick
                  items={[]}
                  onPick={({ latlng: p }) => position([p.lat, p.lng])}
                />
                {coords.map((v, i) => (
                  <label key={i}>
                    {i ? "Longitude" : "Latitude"}
                    <input
                      required
                      type="number"
                      step="any"
                      value={v}
                      onChange={(e) =>
                        position(
                          coords.map((x, j) => (i === j ? e.target.value : x)),
                        )
                      }
                    />
                  </label>
                ))}
                <div className="saveActions">
                  {!current?.published && (
                    <button value="draft" disabled={busy}>
                      Save draft
                    </button>
                  )}
                  <button className="primary" value="publish" disabled={busy}>
                    {current?.published ? "Save changes" : "Publish event"}
                  </button>
                </div>
              </form>
            )}
            {message}
          </section>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
