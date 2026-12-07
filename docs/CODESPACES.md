# DevProof in a GitHub Codespace

## ملخص بالعربي

- **إزاي تفتحه:** افتح الريبو على GitHub، اضغط **Code** ثم تبويب **Codespaces** ثم **Create codespace on main**. أول مرة تاخد كام دقيقة، وهي بتجهز كل حاجة لوحدها: تثبيت الباكدجز، البناء، قاعدة البيانات، والمستخدم بتاع الدخول.
- **بعد ما يفتح:** افتح تلات تيرمنالات وشغل `pnpm dev:api` و`pnpm dev:dashboard` و`pnpm dev:portal`. الأرقام: 4000 للـ API، 5173 للداشبورد، 5174 لبوابة العميل.
- **من الموبايل:** من تبويب **Ports** في VS Code اضغط على الرابط بتاع بورت 5173. التلات بورتات معمولين **Public**، يعني أي حد معاه الرابط يقدر يفتحهم، فخليهم **Private** لو مش محتاجهم من بره.
- **الدخول:** `owner@devproof.local` وكلمة السر `ChangeMe-DevProof-2026`.
- **حدود الخطة المجانية:** 120 ساعة تشغيل و15 جيجا-شهر تخزين في الشهر، وماكينة 2 كور (يعني حوالي 60 ساعة تشغيل فعلية). لو سبتها من غير استخدام بتقف لوحدها بعد 30 دقيقة، وأقصى مدة 12 ساعة متواصلة.
- **مهم:** الكود سبيس **بيقف** (pause)، ومش استضافة دائمة. الرابط بيبطل شغال لما يقف، والمساحة بتتمسح بعد 30 يوم من غير استخدام. أي حاجة عايزها تفضل شغالة للناس لازم تتحط على سيرفر.

## What this container gives you

The `.devcontainer` folder describes the whole environment, so a Codespace needs no manual installation:

| Piece | What it is |
| --- | --- |
| Base image | Node 22 (the version the repo targets), Debian bookworm |
| pnpm | Installed globally in the image |
| Browser | Chromium at `/usr/bin/chromium`, exported as `CHROME_PATH`, plus the system libraries Playwright needs |
| Fonts | Liberation, DejaVu, Noto Core (Arabic) and Noto emoji, so the Arabic dashboard and exported PDFs render properly |
| Setup script | `.devcontainer/post-create.sh`: installs dependencies, builds every package, applies migrations, seeds the owner account |
| Ports | 4000 (API), 5173 (dashboard), 5174 (client portal), all public and forwarded automatically |

## Open it

1. On GitHub, open the repository.
2. Click **Code**, then the **Codespaces** tab, then **Create codespace on main**.
3. Wait for the container to build and for the setup script to finish. The first build takes a few minutes because the image is built and packages are downloaded. The terminal ends with `==> Ready.` and the three commands to start.

Later visits are faster: the codespace resumes with `node_modules`, the build output and the database already in place.

## Start the three apps

The API has to be running before the two front ends, because both Vite dev servers proxy `/api` to `127.0.0.1:4000`.

```bash
# Terminal 1 - API on 4000, Swagger UI at http://localhost:4000/docs
pnpm dev:api

# Terminal 2 - dashboard on 5173
pnpm dev:dashboard

# Terminal 3 - client portal on 5174
pnpm dev:portal
```

The local agent, if you want it in the container:

```bash
DEVPROOF_HOME=~/.devproof pnpm --filter @devproof/local-agent dev
```

Opening a forwarded port: in VS Code, the **Ports** panel lists 4000, 5173 and 5174. Click the globe icon next to a port to open it in a browser tab, or right-click and **Copy Local Address** for the URL.

## Open it from your phone

The three ports are marked `visibility: "public"` in `devcontainer.json`, so the forwarded URL works from any device without a GitHub login. Open the **Ports** panel, copy the URL for port 5173, and open it on your phone. That URL serves the dashboard, and its `/api` calls are proxied to the API inside the container, so the whole app works from that single link.

Public means anyone who has the link can open it. If you only need it from your laptop, set the port to **Private** in the Ports panel, or change `visibility` in `devcontainer.json` and rebuild.

The portal on 5174 is a separate link, because the portal has its own origin and password flow.

## Log in

```
owner@devproof.local
ChangeMe-DevProof-2026
```

The setup script seeds that owner account. To use different credentials, put `SEED_OWNER_EMAIL` and `SEED_OWNER_PASSWORD` in a `.env` at the repository root (or export them) before the first seed:

```bash
rm -rf data/pg
SEED_OWNER_EMAIL=you@example.com SEED_OWNER_PASSWORD='something-long' pnpm db:seed
```

Once the user exists the seed does nothing, so re-running it will not reset the password.

The defaults for every setting live in `apps/api-server/src/env.ts`, and a Codespace runs fine on those defaults: embedded PGlite in `./data/pg`, local artifact storage in `./data/artifacts`, port 4000, cookie not marked secure. To change one, copy `deploy/.env.example` to `.env` at the repository root: the API and both database CLIs load that file, and a variable exported in the shell wins over it. `containerEnv` in `devcontainer.json` works too, and is the right place for something every terminal should see.

## Screenshots, video and PDF

The capture features in `packages/demo-studio`, `packages/qa-engine` and `packages/documentation` launch a real browser. They look for `CHROME_PATH` first, then `/usr/bin/google-chrome`, `/usr/bin/chromium` and `/usr/bin/chromium-browser`. The image sets `CHROME_PATH=/usr/bin/chromium`, so screenshot, video and PDF jobs work without configuration. The setup script prints which browser it found.

If a job reports `BLOCKED` with "no Chrome or Chromium binary", the browser is missing from the image:

```bash
npx playwright install --with-deps chromium
export CHROME_PATH=/usr/bin/chromium   # or the path playwright printed
```

## Free plan limits

From GitHub's billing documentation (December 2026):

| Limit | GitHub Free (personal account) |
| --- | --- |
| Compute | 120 core-hours per month |
| Storage | 15 GB-month per month |
| Idle timeout | 30 minutes by default, configurable from 5 to 240 minutes |
| Maximum lifetime | 12 hours per session, even while you are active |
| Auto-deletion | 30 days after the codespace is stopped, unless you keep it |

The default machine has 2 cores, and a 2-core machine counts 2 core-hours per hour, so 120 core-hours is roughly 60 hours of running time per month. A stopped codespace costs storage only. A custom dev container like this one also counts toward storage, because the image is stored with the codespace.

Sources: [Codespaces billing](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces), [codespace lifecycle](https://docs.github.com/en/codespaces/about-codespaces/understanding-the-codespace-lifecycle), [idle timeout](https://docs.github.com/en/codespaces/setting-your-user-preferences/setting-your-timeout-period-for-github-codespaces), [automatic deletion](https://docs.github.com/en/codespaces/setting-your-user-preferences/configuring-automatic-deletion-of-your-codespaces).

## A Codespace pauses, it is not hosting

A codespace is a development machine, not a server. When it times out or you stop it, the process dies, the forwarded URLs stop answering, and the app is unreachable. It has no custom domain, no uptime guarantee and no backups beyond your git history.

What that means in practice:

- The links you share while it runs stop working when it stops.
- Data lives in `./data/pg` inside the container. It survives a stop and restart, and it is lost when the codespace is deleted. Commit what matters, or point `DATABASE_URL` at a real Postgres.
- Anyone you want to use the app after a pause needs you to start the codespace again and resend the URL.

For anything that has to stay reachable, deploy it. `docs/DEPLOYMENT.md` and `deploy/` describe the container setup: API, static dashboard, static portal, Postgres.

## What was tested when this was written

Written in a Linux workspace with Node 22 and pnpm. No Docker daemon and no Codespaces were available there.

Tested for real:

- `devcontainer.json` validated against the dev container schema (the base spec plus the VS Code and Codespaces additions), 0 errors. A deliberately broken copy of the file was rejected by the same check.
- Every command in `post-create.sh` was run in order: `pnpm install --frozen-lockfile`, `pnpm -r build`, `pnpm --filter @devproof/database migrate`, `pnpm --filter @devproof/database seed`. All exited 0.
- The API started from the built output and answered `/health` and `/health/ready` with HTTP 200, and `POST /api/v1/auth/login` with the seeded owner returned HTTP 200.
- Both Vite dev servers started, answered on 5173 and 5174, and served the app after the Codespaces host name was allowed.

Not tested:

- The Dockerfile was never built. No Docker daemon here, so the `apt-get` install of Chromium and the fonts, and the global `pnpm` install, are unverified until the first Codespace build.
- Nothing ran inside Codespaces: no port forwarding, no public URLs, no browser on a phone.

## If something goes wrong

- **"Blocked request. This host is not allowed"** from a Vite page: the Codespace URL is not in `server.allowedHosts`. Both Vite configs allow `.app.github.dev` and `.githubpreview.dev`. A different domain needs adding there.
- **Port 4000 or 5173 shows nothing**: check the terminal for that app. The API exits on a bad `DATABASE_URL`, and the dashboard needs the API for anything past the login page.
- **Login fails with the seeded account**: the database may be from an older schema. `rm -rf data/pg && pnpm db:migrate && pnpm db:seed`.
- **Changed the container config**: run **Codespaces: Rebuild Container** from the command palette.
- **Pulled new commits**: `pnpm install --frozen-lockfile && pnpm -r build`, then restart the apps.
