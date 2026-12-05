# Lacquer Library

A private nail polish catalog, inventory tracker, and roulette picker built with React, Vinext, and a Cloudflare D1 database.

## Features

- 2,039 imported shades from seven accessible official brand catalogs.
- All eight requested brands supported for manual inventory entry.
- Search by shade, brand, description, color family, and finish.
- Saved inventory with notes, wear counts, last-worn date, duplicate prevention, and revision checks.
- Roulette chooses only owned shades, with brand and unworn filters.
- Personal nail photos alongside the original brand photos, including collection cards and roulette results.
- Inventory is scoped to the signed-in user on Sites, or one shared household on the home server. Product snapshots survive future catalog changes.

Bee's Knees Lacquer currently protects its storefront with a password. Its catalog status explains the gap, and manual entry works. The catalog is a dated snapshot of public listings, not a historical archive. Photos remain on official brand CDNs. Classification derived from descriptive text can be approximate.

## Run on your home network

The Docker version runs the compiled app, its database, and personal photo storage on your own computer. It uses one household password and one shared collection across your devices. It works independently of the published Sites version. Cloud inventory and photos are not automatically copied or synchronized.

Requires Docker with Compose and Node 22.13 or later for the one-time setup. On Windows, start Docker Desktop in Linux container mode. Run these commands from this `site` directory, replacing the address with the Docker computer's home-network IPv4 address:

```powershell
node scripts/home/configure.mjs --bind-ip 192.168.1.191
docker compose up -d --build
docker compose ps
```

Open `http://192.168.1.191:8788` from a phone or computer on the same home network. The generated household password is in `.home/access.txt`. Setup saves a password hash and session key in `.home/auth.json` and network settings in `.env`. These files stay out of source control and the Docker image. Keep `.home` with this installation when moving it to another computer.

The app listens only on the configured address. Reserve that address for this computer in your router if you want the bookmark to remain stable. The computer must be awake and Docker must be running. The Compose restart policy starts the app again when Docker starts, unless you explicitly stopped it.

Inventory and personal photos are stored in the Docker volume `lacquer-library_lacquer_data`, separate from the image. Database migrations run at startup. Rebuilding or replacing the container preserves this volume. The home gateway validates the household session before supplying the app's trusted identity header.

The container reads its settings from environment variables: `PORT`, `DATA_DIR`, `AUTH_FILE`, `ALLOWED_HOSTS` (a comma-separated list of exact Host names, with the port when it is not the standard one) and `PUBLIC_SCHEME`. `PUBLIC_SCHEME` is the scheme browsers use to reach the app, `http` or `https`. It defaults to `http`, which suits the home setup above. Set it to `https` only when an HTTPS proxy sits in front: same-origin checks then expect `https` and the session cookie is marked `Secure`. Forwarded headers from the proxy are ignored, and any other value stops the server at start.

Useful commands, run from this directory:

```powershell
docker compose logs --tail 100 -f app
docker compose restart app
docker compose stop app
docker compose start app
```

After changing the app or refreshing the catalog, rebuild and start the updated version:

```powershell
docker compose up -d --build
```

`docker compose down` removes the container while retaining its data. Do not add `--volumes` or `-v` unless you intend to erase the household collection and photos.

### Back up the collection and photos

Run the backup script from PowerShell:

```powershell
.\scripts\home\backup.ps1
```

It stops only this app, verifies that it has stopped, archives the data volume, and starts the app again even if copying fails. The default destination is a new `../lacquer-backups/yyyyMMdd-HHmmss-fff` folder outside `site`. Use `-Destination D:\Backups\lacquer-20261004` to choose another new folder. Existing destinations are rejected.

Each backup contains `data.tar.gz`, `.home/auth.json`, `.home/access.txt`, and `.env`. Temporary local development data and verification state are excluded.

Keep this backup private because it includes the household password and session key. To restore, stop the app, restore `data.tar.gz` into an empty `lacquer-library_lacquer_data` volume, restore `.home` and `.env` to this directory, then run `docker compose up -d`. Update the saved IP address if moving to another host.

## Local development

Requires Node 22.13 or later.

1. Install dependencies with the repository's approved installer: npm run install:ci
2. Create a local Wrangler config with a D1 binding named DB, database_name site-creator-d1, database_id 00000000-0000-4000-8000-000000000000, and migrations_dir pointing to drizzle.
3. Apply migrations: npx wrangler d1 migrations apply site-creator-d1 --local --config YOUR_CONFIG --persist-to .wrangler/state
4. Run npm run dev and open http://127.0.0.1:5173
5. The local Sign in link uses the starter's local test identity. Production uses Sites sign-in.

Production migrations are in drizzle/. For the hosted version, publish through the Sites workflow so migrations and bindings are applied. The Docker setup above supplies its own household authentication gateway and applies migrations to its local database. Any other deployment must also provide a trusted identity gateway before exposing the Worker.

## Refresh the catalog

Run from this directory:

    node scripts/scrape-catalog.mjs --output public/catalog.json

To refresh one brand:

    node scripts/scrape-catalog.mjs --output public/catalog.json --brand mooncat

The script paginates official public storefront data, omits non-polish merchandise and bundles, and retains the prior brand catalog when an import fails. It does not bypass password protection. Review the per-brand status and changes after each run, then build and publish the updated snapshot. No recurring refresh is scheduled.

See CATALOG-SOURCES.txt for source and classification details.

## Verification

    npx tsc --noEmit
    npm run lint
    npm run build

Local functional verification covers authentication, duplicate additions, manual BKL entries, notes, wear increments, persistence, invalid values, cross-origin requests, stale-write conflicts, and removal. Browser checks cover catalog search, structured WebMCP search/add actions, roulette, and responsive presentation.

Home authentication unit tests:

```powershell
node --test scripts/home/auth.test.mjs
```

With the Docker app running, verify sign-in, rejected forged identity headers, origin/Host checks, catalog access, and shared household storage. Then recreate the container and verify that the inventory and photo survive:

```powershell
node scripts/home/verify.mjs prepare
docker compose up -d --force-recreate --wait
node scripts/home/verify.mjs finish
```

The smoke check creates one uniquely named test polish and personal photo. `finish` verifies persistence and removes that test data. If a check is interrupted after `prepare`, run `finish` before starting another check. The script uses the address and password in `.home/access.txt`; set `HOME_TEST_URL` if the server address has changed.

## Personal polish photos

Open a saved polish's details and use **On my nails > Upload my photo**. One personal photo can be saved for each polish, replaced, or removed. Brand images are preserved. Personal photos appear on collection cards and roulette results; both the brand and personal photo remain visible in details.

The browser accepts JPEG, PNG, and WebP files up to 20 MB, resizes the longest edge to at most 1,800 pixels, and re-encodes to JPEG before uploading (5 MB server limit). Re-encoding omits original camera/location metadata. HEIC must first be exported as JPEG.

Photo bytes are stored in the BUCKET R2 binding, backed by local persistent storage in Docker. D1 stores the current opaque photo ID separately from the catalog product and the notes/wear revision. All reads and writes verify the signed-in inventory owner, and image responses are private and noncacheable. Updates compare the prior photo key so simultaneous replacements cannot unlink the winning image. Removing the inventory entry unlinks its personal photo.

Photo verification covers valid upload/read/reload, rejected formats and oversized files, user isolation, competing replacements, removed/obsolete photo URLs, preservation of brand images, and unsaved note drafts.
