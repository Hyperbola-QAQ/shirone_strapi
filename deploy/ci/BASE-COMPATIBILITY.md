# Reviewed CMS base transition

The release baseline `2f430442387b2db6277f0e7c29f7c33327e8e35c` and
`f78b7bd3c38d6f19168a9d6fe38994af761ecc1e` have identical CMS files,
lockfiles, and release build scripts apart from the three base-selection files
listed in `automatic-release-adapter.py`. The reconstruction change selects a
domestic mirror first and falls back to an official source with the same pinned
Node and PostgreSQL manifest digests. PostgreSQL is an integration-test input,
not the production CMS image. Both paths check platform and PostgreSQL user.

On 2026-11-15, the old and new Node reconstruction Dockerfiles were built
locally without network access, with the same locally cached pinned Node parent
and the Node binary verified against the reconstruction script's SHA-256
`94efd062ed066c1a0b332e18249859c905e920eeada5df55d24c99b919629a90`.
Docker inspection reported identical root filesystem diff IDs and runtime
configuration. The image IDs differed, so this is not a claim of byte-identical
OCI manifests or identical build metadata. The new exact release image passed
the hosted integration suite in run 43661303086.

This supports the narrow rollback compatibility decision for this transition;
it does not prove safety for CMS schema changes or arbitrary future base
reconstructions. The controller requires the exact baseline, a descendant of
the reviewed transition, precisely these changed paths and exact Git blobs;
it retains all live-image, signed-artifact and health checks. Any additional
CMS input change remains a hard stop.

## Shirone 2.2.0 transition on 2026-12-27

The production release record names source `f5e75a6a0d8914fd3a23934bef56ae900544869a`.
The tested application commit is `2c32ce720004ddcd5c5f3b775b5e30a560171685`.
The controller accepts only their specific transition through a direct child of
the tested commit that changes this document, the controller adapter and its
test. An additional changed path or parent fails this check.

The CMS remains on Strapi 5.60.0 and Node 22.23.4. The CMS Dockerfile,
dependencies, lockfile, content types and database configuration are unchanged.
The two runtime changes select existing JSON fields for SSR and filter hidden
posts and normalize aliases in the search index. The other CMS differences
are tests and a token setup script outside the CMS runtime image. The root
Dockerfile and dependency changes apply to the frontend.

In a disposable PostgreSQL 18.4 database, the deployed CMS image
(`sha256:2318070ed4d356ae7091389c80b989ece302d7964d3578507937421a0d1fe02b`),
a local build of the candidate, and the deployed image again each reached
health and read the same published test article. The candidate republished
the article with updated text and metadata. The restored image read the new
text. Each schema dump had 45 tables and the same SHA-256 after removing the
random pg_dump restrict markers
(`6a590db8ae5041e0aabebbc12f02e14739435fd812a9542007549338815c1729`).
The hosted workflow independently tests the exact release images. Signature,
image digest, Deployment UID, release lock, live health and rollback checks
still apply.
