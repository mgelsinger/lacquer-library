# Lacquer Library

A private nail polish catalog, inventory tracker, and roulette picker built with React, Vinext, and a Cloudflare D1 database.

## Features

- 2,039 imported shades from seven accessible official brand catalogs.
- All eight requested brands supported for manual inventory entry.
- Search by shade, brand, description, color family, and finish.
- Saved inventory with notes, wear counts, last-worn date, duplicate prevention, and revision checks.
- Roulette chooses only owned shades, with brand and unworn filters.
- Inventory is scoped to the signed-in user. Product snapshots survive future catalog changes.

Bee's Knees Lacquer currently protects its storefront with a password. Its catalog status explains the gap, and manual entry works. The catalog is a dated snapshot of public listings, not a historical archive. Photos remain on official brand CDNs. Classification derived from descriptive text can be approximate.

## Local development

Requires Node 22.13 or later.

1. Install dependencies with the repository's approved installer: npm run install:ci
2. Create a local Wrangler config with a D1 binding named DB, database_name site-creator-d1, database_id 00000000-0000-4000-8000-000000000000, and migrations_dir pointing to drizzle.
3. Apply migrations: npx wrangler d1 migrations apply site-creator-d1 --local --config YOUR_CONFIG --persist-to .wrangler/state
4. Run npm run dev and open http://127.0.0.1:5173
5. The local Sign in link uses the starter's local test identity. Production uses Sites sign-in.

Production migrations are in drizzle/. Publish through the Sites workflow so migrations and bindings are applied. Do not deploy this Worker outside the authenticated Sites gateway without replacing the trusted identity-header integration.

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

## Personal polish photos

Open a saved polish's details and use **On my nails > Upload my photo**. One personal photo can be saved for each polish, replaced, or removed. Brand images are preserved. Personal photos appear on collection cards and roulette results; both the brand and personal photo remain visible in details.

The browser accepts JPEG, PNG, and WebP files up to 20 MB, resizes the longest edge to at most 1,800 pixels, and re-encodes to JPEG before uploading (5 MB server limit). Re-encoding omits original camera/location metadata. HEIC must first be exported as JPEG.

Photo bytes are stored in the BUCKET R2 binding. D1 stores the current opaque photo ID separately from the catalog product and the notes/wear revision. All reads and writes verify the signed-in inventory owner, and image responses are private and noncacheable. Updates compare the prior photo key so simultaneous replacements cannot unlink the winning image. Removing the inventory entry unlinks its personal photo.

Photo verification covers valid upload/read/reload, rejected formats and oversized files, user isolation, competing replacements, removed/obsolete photo URLs, preservation of brand images, and unsaved note drafts.
