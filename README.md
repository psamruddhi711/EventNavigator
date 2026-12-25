# EventNavigator

Discover upcoming campus events on a map, reserve a place and collect a PDF certificate after check-in. Built with React, JavaScript, Leaflet, OpenStreetMap, Express and MySQL 8.

## Using the app

- **Explore** opens at Pune, India. The numbered cards correspond to clickable map markers. Search by title, category or venue, sort by date or distance and filter by radius.
- **Use my location** requests browser permission once per click. You can also open the location menu and choose a point on the map. The blue dot marks the distance origin. Distances use the Haversine formula in kilometres and measure straight-line separation. The directions link opens Google Maps for travel routes.
- **Attendees** create an account, register or cancel before an event starts and find their bookings in My events. Open the event after check-in to download its certificate.
- **Organizers** choose Organizer at signup. Under Manage, create an event and save a private draft or publish immediately. Open a draft to edit or publish. Organizers can edit their own upcoming events, see their registrations, mark attendance and delete events without registrations. Publishing makes an event discoverable and cannot be reversed by saving an edit.
- **Administrators** manage every event and draft. They sign in with the configured account. Manage lets them create events, pick coordinates, edit upcoming events, inspect registrations, delete empty events and mark attendance once an event starts. Check-in releases the certificate automatically.
- The optional examples are fictional Pune events with approximate venue coordinates. The app only displays events in its own database.

## Run locally

Use Node.js 24, npm and MySQL 8. From a MySQL administrator session, create a dedicated database and account. Replace the password placeholder.

```sql
CREATE DATABASE eventnavigator CHARACTER SET utf8mb4;
CREATE USER 'navigator'@'localhost' IDENTIFIED BY 'replace-with-a-random-password';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, REFERENCES ON eventnavigator.* TO 'navigator'@'localhost';
```

Copy `.env.example` to `.env`. Set DB_PASSWORD and a unique ADMIN_EMAIL and ADMIN_PASSWORD (12 or more characters). For local caching_sha2_password authentication set DB_PUBLIC_KEY to the absolute path of the server's trusted public_key.pem using forward slashes. For remote MySQL configure DB_CA with a trusted CA certificate and use a matching host name. Set SEED=true for sample events when the events table is empty.

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:4173. Existing student accounts become attendees. Older events stay published under admin control. Startup creates missing tables and provisions the admin once. Changing the variables does not reset existing credentials. Rebuild after frontend changes. The optional start-local.ps1 helper only restarts the original development workspace's isolated database on port 3349.

## Architecture and tests

Express serves the Vite build and same-origin JSON API. Passwords use salted scrypt. Sessions use 24-hour HTTP-only cookies with hashed tokens stored in MySQL. Mutations require the X-EventNavigator header set to 1. Registration uses an event row lock and a unique event/attendee pair to prevent overbooking and duplicates. Browser coordinates stay in the client. The tile provider receives map area requests, and directions open an external service.

| API path                        | Methods      | Access                                      |
| ------------------------------- | ------------ | ------------------------------------------- |
| /api/signup, /api/login         | POST         | Public, rate limited                        |
| /api/logout                     | POST         | Signed in                                   |
| /api/events                     | GET, POST    | Public listing, organizer or admin creation |
| /api/events/:id                 | PUT, DELETE  | Owner or admin                              |
| /api/events/:id/publish         | PUT          | Owner or admin                              |
| /api/events/:id/registration    | POST, DELETE | Attendee                                    |
| /api/events/:id/roster          | GET          | Owner or admin                              |
| /api/events/:id/attendance/:uid | PUT          | Owner or admin                              |
| /api/events/:id/certificate     | GET          | Confirmed attendee                          |

Run `npm test` for distance tests. To exercise the API, run the server with a dedicated local development database and set TEST_LOCAL=yes in the test shell, then run `node --env-file=.env --test app.test.js`. The suite creates temporary users and an event, tests concurrent reservations, moves that event into the past, checks PDF permissions and cleans up.

## Deployment

Build with npm ci and npm run build. Deploy the server, schema and dist directory with runtime dependencies. Supply secrets through the host environment. Set NODE_ENV=production, SEED=false and the required HOST and PORT. Use HTTPS behind a reverse proxy for secure cookies and browser geolocation. Restrict database network access, back up MySQL and use a production tile service suited to your traffic. Review the [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/). The built-in login limiter is process-local. Use shared rate limiting if scaling to multiple instances. The PDF template uses standard Latin fonts.
