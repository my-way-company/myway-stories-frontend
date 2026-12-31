# My Way · Stories

Front-end examples from the **My Way** series: small Alpine.js applications built from native ES modules, with no build step. Most stories build on an earlier one.

- Live demo and articles: [my-way.company](https://my-way.company/)
- Backend for Stories 02, 04 and 07: [myway-stories-backend](https://github.com/my-way-company/myway-stories-backend)
- Questions: [contact us](mailto:marin@my-way.company)

## Requirements

- Git, or the ZIP download from GitHub
- Python 3 (or any static HTTP server)
- Docker, for Story 02 (together with a running [myway-stories-backend](https://github.com/my-way-company/myway-stories-backend)) and for the Story 07 tests

The stories (frontend web) need no Node.js on the host, no `npm install` and no build step; the backend (Stories 02 and 07) has its own requirements (see [its README](https://github.com/my-way-company/myway-stories-backend#readme)). The commands are for a Linux or macOS terminal. On Windows, use WSL.

## Download

```sh
git clone https://github.com/my-way-company/myway-stories-frontend myway-stories-frontend
cd myway-stories-frontend
```

With the ZIP download, unpack it, rename the folder to `myway-stories-frontend` and change into it. All later commands run from this folder.

## What is inside

```text
src/
├── index/          landing page of the examples
├── story-01/src/
├── story-02/src/
├── story-04/src/
├── story-06/       nginx and njs configuration
└── story-07/       src/ and test/
```

## The stories

| Story      | What it shows                                                      | Run locally / What you get                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `story-01` | Hard-coded task board: app shell, hash routing, page lifecycle     | Yes<br>The complete static app in `src/story-01/src/`                                                                                                                          |
| `story-02` | The same app, with tasks stored behind the backend API             | Yes, with the database and backend<br>The front-end in `src/story-02/src/`; the backend is in [myway-stories-backend](https://github.com/my-way-company/myway-stories-backend) |
| `story-04` | Sign-in, user menu and a cache for derived lists                   | No, [live demo only](https://example.my-way.company/stories/story-04/)<br>The front-end in `src/story-04/src/`, without Keycloak (see below)                                   |
| `story-06` | nginx and njs configuration behind Story 04                        | No, files to copy<br>`auth.js` and the nginx configuration in `src/story-06/`                                                                                                  |
| `story-07` | Browser tests and one end-to-end test for the Story 02 application | Yes<br>The Story 02 app and its Playwright tests in `src/story-07/`                                                                                                            |

The download contains the code of every story. Stories 01, 02 and 07 run on your machine with the steps in their sections.

Story 04 does not run locally. Its sign-in needs Keycloak with a realm and a confidential client, nginx with the njs module, TLS, and the backend's private API behind them. That is a whole identity setup, too much for a local example, so try Story 04 on the [live demo](https://example.my-way.company/stories/story-04/); its code is in `src/story-04/src/`.

Story 06 continues Story 04: it is the sign-in layer in front of it, and Story 04 on the live demo uses the same `src/story-06/njs/auth.js`. Story 06 is not an application to start, but its files can be reused: copy `auth.js` and the nginx files into your own nginx and Keycloak setup, as described in [Story 06](#reuse).

---

### Story 01: a static Alpine.js application (hard-coded example)

Article: [Start with a static Alpine.js application](https://my-way.company/blog/blog-01.html)

A small task board built from native ES modules and one vendored library, [Alpine.js](https://alpinejs.dev). It has two pages, Home and Tasks, hash routing, and a hard-coded task list. Changes live only in the browser tab, and a refresh restores the original data. There is no backend, no login, and no API call.

The data is deliberately simple. What matters is the structure: an application shell, a router with an explicit page lifecycle, and page modules that later stories build on.

```text
story-01/src/
├── index.html                 application shell and startup fallback
├── assets/css/styles.css
├── assets/js/
│   ├── bootstrap.js           entry point; the only module that reads window and document
│   ├── app.js                 composition root; registers components and starts Alpine
│   ├── base.js, router.js     shell state, hash routing, page lifecycle
│   ├── data-state.js          filtering, sorting, and pagination through getters
│   ├── routes.js              route map and story texts
│   ├── async.js, diagnostics.js, highlight.js, http.js, toast.js
│   └── vendor/alpinejs@3.x.x/ Alpine.js 3.16.3, ESM build
└── pages/
    ├── home/                  home.html + home.js
    └── tasks/                 tasks.html + tasks.js
```

#### Run

```sh
python3 -m http.server 8000 --directory src
```

```mermaid
flowchart LR
  browser["Host: browser"]
  python["Host: Python static server (python3 -m http.server)<br/>listens :8000, serves src/"]

  browser -->|"http://localhost:8000"| python
```

Open <http://localhost:8000/story-01/src/#/home>.

Stop the server with `Ctrl+C`. Opening `index.html` from disk (`file://`) does not work, because the browser loads the ES modules and page fragments over HTTP.

---

### Story 02: tasks through the backend API

Story 02 keeps the shell and the Tasks page from Story 01, but reads and changes tasks through the backend API. After a refresh, the data comes from the backend; the browser is no longer its only source.

| File                             | Responsibility                                                            |
| -------------------------------- | ------------------------------------------------------------------------- |
| `assets/js/app.js`               | Wires the browser dependencies and starts Alpine                          |
| `assets/js/base.js`, `router.js` | Hash navigation, fragment loading, page lifecycle                         |
| `assets/js/requester.js`         | `fetch`, response status, timeout, cancellation                           |
| `pages/tasks/tasks.api.js`       | Task endpoints and the check of the response shape                        |
| `pages/tasks/tasks.logic.js`     | Filtering, sorting, pagination and form conversion, no browser dependency |
| `pages/tasks/tasks.js`           | Alpine state, the dialog, and coordination of user actions                |

- The API is on the same origin: `GET` and `POST /api/v1/tasks`, `PATCH` and `DELETE /api/v1/tasks/:id`. Story 02 and this API are public.
- A response is checked before it enters the page state. An unexpected shape shows a load error instead of an empty list.
- Writes run one at a time. After an uncertain outcome, the page syncs its state with the backend again.
- A new read in the same tab waits for the writes already in flight, so coming back to the Tasks page shows the state after those writes, not before.
- Filtering, sorting and pagination run in the browser over one fetched list. That suits a small demo data set; a large one would need backend pagination and a different API contract. The pure logic can be tested without Alpine or the DOM.

#### Run

Story 02 calls `/api/v1/tasks` on its own origin. Locally, nginx serves the stories and forwards `/api/` to the backend.

```mermaid
flowchart LR
  browser["Host: browser"]
  gateway["Container: myway-stories (nginx:stable)<br/>listens :8000, published as localhost:8000<br/>/ → src/ (read-only volume) · /api/ → backend"]
  backend["Host: backend, Node.js (npm run dev-watch)<br/>listens :8080 on all interfaces"]
  postgres["Container: myway-postgres (postgres:18)<br/>listens :5432, published as localhost:5432"]

  browser -->|"http://localhost:8000"| gateway
  gateway -->|"http://#lt;BACKEND_HOST#gt;:8080"| backend
  backend -->|"localhost:5432 (PG_HOST, PG_PORT in app/.env)"| postgres

  classDef docker stroke-dasharray: 6 4
  class gateway,postgres docker
```

Containers (dashed) run in Docker; the rest runs directly on your machine. `<BACKEND_HOST>` is explained in step 2 below.

1. **Prerequisite: the backend must be running.** The detailed steps are in the [myway-stories-backend README](https://github.com/my-way-company/myway-stories-backend#readme): they start PostgreSQL in the `myway-postgres` container, create the database and run the API on port 8080. `ALLOW_URL` in its `app/.env` must be `http://localhost:8000` (the default in `.env.example`).
2. If the Python server from Story 01 is still running, stop it: both use port 8000.  
   In the configuration below, replace `<BACKEND_HOST>` with the IP address of the machine running the backend. Copy it from `ADDR=` in the backend's start log line, without the port: for `INFO: MYWAY-BACKEND => … | ADDR=172.18.1.10:8080 |` it is `172.18.1.10` (do not use `localhost` or `127.0.0.1`: inside the nginx container they point to the container itself).  
   Then, from the `myway-stories-frontend` folder, create the nginx configuration and start nginx:

   ```sh
   cat > local-nginx.conf <<'EOF'
   server {
       listen 8000;
       root /usr/share/nginx/html;
       location /api/ {
           proxy_pass http://<BACKEND_HOST>:8080;
       }
   }
   EOF

   docker run --rm --publish 8000:8000 --name myway-stories \
     --volume "$PWD/src:/usr/share/nginx/html:ro" \
     --volume "$PWD/local-nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
     nginx:stable
   ```

   nginx now serves `src/` on <http://localhost:8000> and forwards `/api/` to the backend. It runs in the foreground; `Ctrl+C` stops it and removes the container.

3. Open <http://localhost:8000/story-02/src/#/tasks>. Tasks you add are stored in the backend database.

#### Stop and clean up

Stop the backend and nginx with `Ctrl+C`, each in its own terminal; `--rm` removes the `myway-stories` container. Then, from the `myway-stories-frontend` folder:

```sh
docker stop myway-stories                 # only if nginx is still running; --rm removes it on stop
docker rm --force myway-postgres          # deletes the database container and all its data
docker image rm nginx:stable postgres:18  # deletes the images; skip it if other containers use them
rm local-nginx.conf                       # the nginx configuration from step 2
```

To keep the tasks for later, run `docker stop myway-postgres` instead of `docker rm --force myway-postgres`, and start the database again with `docker start myway-postgres`.

---

### Story 04: sign-in and a derived-data cache

Story 04 keeps the Task API and the user actions from Story 02. It adds sign-in with a user menu and a bounded cache for the three derived lists: filtered, sorted and paginated. The "Derived-data cache" panel shows how many times Alpine read each getter and how many times the result was recomputed.

It needs the whole sign-in layer (nginx with njs and Keycloak) in front of it, so it does not run with the [Story 02](#story-02-tasks-through-the-backend-api) setup alone; try it on the [live demo](https://example.my-way.company/stories/story-04/). The private API is on the same origin under `/api/v1/story-04/tasks`, behind the sign-in layer from [Story 06](#story-06-the-bff-session-layer-in-nginx-and-njs). The edge nginx checks the session on that path too, writes and sign-out carry the session CSRF token, and each user sees only their own tasks.

- The cache keeps the last inputs and the result of each stage, not a history of queries. The filtered list depends on the task array reference, the status filter and the search; the sorted list adds the column and direction; the paginated list adds the page and the page size.
- A change to the tasks sets a new array reference, so the previous results no longer apply. The cache changes how often the lists are computed, not the rules in `tasks.logic.js`.
- The Task API waits for writes in flight before a new read, so the cache is filled with the state after the write, even when the user comes back to the page before the earlier request has finished.
- The counters are diagnostics outside the reactive getters: counting reactively while a getter is read would only trigger more reads. The panel is updated in a controlled way and does not affect the result.

To see the cache work, switch the Tasks page to the "Table" view and press "Reset counters". Changing the page should recompute only the pagination; changing the sort, the sorting and the pagination; changing the search, all three stages. The read count can be higher than the compute count, because several HTML bindings read the same getters.

Limitation: one `GET /api/v1/story-04/tasks` brings the whole private list into the browser. The cache cuts repeated work on that list; a growing data set would need backend pagination and a change to the API contract. Story 04 adds no external dependency and no separate backend.

---

### Story 06: the BFF session layer in nginx and njs

Article: [Inside MyWay auth.js, a session layer in njs](https://my-way.company/blog/blog-06.html)

The edge configuration that signs users in to Story 04: a backend for frontend (BFF) that runs inside nginx. nginx is the OpenID Connect client for Keycloak, keeps the access and refresh tokens in its own shared memory, and gives the browser only a session cookie and a CSRF cookie.

It is a reference copy of the configuration behind the live demo. Internal addresses, certificates, and everything unrelated to the Story 04 sign-in have been removed.

```text
story-06/
├── njs/
│   └── auth.js                       session layer: login, callback, check, logout, user-detail, CSRF
└── nginx/
    ├── nginx.conf                    njs module, environment, shared dictionaries, rate limits
    ├── conf.d/00-common.conf         upstreams and default servers
    ├── conf.d/40-example.conf        the example host: public, protected, and internal locations
    └── snippets/
        ├── proxy-common.conf         headers for every proxied request
        └── protected-task-api.conf   CSRF check, auth_request, and the verified user id for the private API
```

- `auth_request /_auth_check` runs `check()` before every protected request: the Story 04 pages, its modules, and its private API.
- Sessions live in the shared dictionary `auth_sessions` (up to 10 hours). Positive introspection answers from Keycloak live in `auth_introspection` (30 seconds by default, never more than 60).
- The backend receives only the verified user id in `X-Auth-Subject`. Cookies, the CSRF header, and any `Authorization` header are removed before the request leaves nginx.

#### Reuse

The files are not a local example to start, but you can copy them under the MIT license: `njs/auth.js` and the nginx files that load it are a starting point for your own nginx and Keycloak. Set your own host names, upstream addresses and certificate paths. They need:

- nginx with the njs module (`ngx_http_js_module`), which ships with the official nginx packages and Docker images.
- Keycloak with a confidential client `nginx-example` in your realm (`myway` in the demo).
- Upstreams named `backend`, `stories`, and `keycloak`, and a TLS certificate in `/etc/nginx/certs/`.
- These environment variables:

| Variable                               | Purpose                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `KEYCLOAK_HOSTNAME`                    | Public host name that serves Keycloak under `/auth`                                        |
| `KEYCLOAK_REALM`                       | Keycloak realm, `myway` in the demo                                                        |
| `KEYCLOAK_EXAMPLE_CLIENT_SECRET`       | Secret of the `nginx-example` client; never commit it                                      |
| `KEYCLOAK_INTROSPECTION_CACHE_SECONDS` | Optional; lifetime of a cached positive introspection, default 30, `0` turns the cache off |

---

### Story 07: testing a no-build Alpine.js application

Article: [Test the task board in a real browser](https://my-way.company/blog/blog-07.html)

Story 07 is the Story 02 task board with a test suite next to it. The application code is the same as in Story 02; only the story texts differ. Browser tests drive the real UI in Chromium against a mocked task API, and one end-to-end test takes a task through nginx, the Node.js API, and PostgreSQL.

#### What the tests check

| File                      | What it checks                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `specs/logic.spec.js`     | Filtering, sorting, pagination, form validation, and the API response contract, imported straight from the application modules                                         |
| `specs/ui.spec.js`        | Cards and table, sorting and pagination, search with highlighting, empty state, text that stays text, the not-found page, and the derived-data cache                   |
| `specs/races.spec.js`     | A double click sends one update, leaving during a write keeps the order, a slow page does not block navigation, an old save does not close a newer dialog              |
| `specs/errors.spec.js`    | A broken response becomes a load error with a retry, failed and uncertain writes explain themselves, a full list asks for a deletion, startup failures show a fallback |
| `specs/resources.spec.js` | No timer or listener survives a request, navigation keeps one page mounted, a destroyed shell stops reacting                                                           |
| `specs/layout.spec.js`    | A card with long unbroken text fits at 320 and 761 px                                                                                                                  |
| `e2e/tasks.e2e.spec.js`   | One task created, completed, edited, and deleted through the real API                                                                                                  |

```text
story-07/
├── src/                        the Story 02 application with Story 07 texts
└── test/
    ├── package.json            @playwright/test, pinned
    ├── playwright.config.js    projects "browser" and "e2e"
    ├── server.js               static server for the browser tests
    ├── fixtures.js             mocked task API and helpers
    ├── specs/                  browser tests
    └── e2e/                    end-to-end test
```

No Node.js on the host. The tests run in the official Playwright image, and their only dependency, `@playwright/test`, is pinned to an exact version. Run the commands from the `myway-stories-frontend` folder.

#### Browser tests

```sh
docker run --rm --init --ipc=host --user "$(id -u):$(id -g)" --env HOME=/tmp \
  --volume "$PWD/src:/src" --workdir /src/story-07/test \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  sh -c 'npm install --no-package-lock --no-audit --no-fund && npx playwright test --project=browser'
```

The suite starts a small static server for Story 07 (`test/server.js`) and answers `/api/v1/tasks` with `page.route`, so it needs no backend. The HTML report is written to `src/story-07/test/outputs/playwright-report/` and traces of failed tests to `src/story-07/test/outputs/test-results/`.

#### End-to-end test

1. **Prerequisite: the backend and nginx must be running.** Start them as in [Story 02](#story-02-tasks-through-the-backend-api), so the stories are on port 8000.
2. Run the test:

   ```sh
   docker run --rm --init --ipc=host --network host --user "$(id -u):$(id -g)" --env HOME=/tmp \
     --volume "$PWD/src:/src" --workdir /src/story-07/test \
     mcr.microsoft.com/playwright:v1.62.0-noble \
     sh -c 'npm install --no-package-lock --no-audit --no-fund && npx playwright test --project=e2e'
   ```

`--network host` lets the browser in the container reach `localhost:8000`; on Docker Desktop, turn on host networking in the settings. The test creates one task and deletes it at the end. If it stops halfway, delete the task whose title starts with `End-to-end task`.

#### Clean up

The test containers remove themselves (`--rm`). To delete the Playwright image and the files the tests wrote, run from the `myway-stories-frontend` folder:

```sh
docker image rm mcr.microsoft.com/playwright:v1.62.0-noble       # deletes the Playwright image
rm -rf src/story-07/test/node_modules src/story-07/test/outputs  # installed @playwright/test, reports and traces
```

After the end-to-end test, stop the backend and nginx and clean up as in [Story 02](#stop-and-clean-up).

---

## License

MIT. See [LICENSE](LICENSE).

```text
  ███╗   ███╗██╗   ██╗   ██╗    ██╗ █████╗ ██╗   ██╗
  ████╗ ████║╚██╗ ██╔╝   ██║    ██║██╔══██╗╚██╗ ██╔╝
  ██╔████╔██║ ╚████╔╝    ██║ █╗ ██║███████║ ╚████╔╝
  ██║╚██╔╝██║  ╚██╔╝     ██║███╗██║██╔══██║  ╚██╔╝    ┌─┐┌─┐┌┬┐┌─┐┌─┐┌┐┌┬ ┬
  ██║ ╚═╝ ██║   ██║      ╚███╔███╔╝██║  ██║   ██║     │  │ ││││├─┘├─┤│││└┬┘
  ╚═╝     ╚═╝   ╚═╝       ╚══╝╚══╝ ╚═╝  ╚═╝   ╚═╝     └─┘└─┘┴ ┴┴  ┴ ┴┘└┘ ┴
```
