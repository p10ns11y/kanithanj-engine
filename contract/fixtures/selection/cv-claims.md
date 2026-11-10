# CLAIMS

Public-work evidence for vocab skills that are not separate Skill nodes in the public graph. A parallel `skill:node` or `skill:postgres` next to `vocab:node` / `vocab:postgres` would match twice (possessed and lacked). Claims flip those vocab ids when this file names an alias.

Only skills with public evidence are listed.

| # | Claim | Source / evidence |
|---|---|---|
| 1 | Node.js: original public repos declare and run on Node (`engines.node`, `@types/node`, and `node` scripts). | https://github.com/p10ns11y/proposales-planner-bench/blob/main/package.json (`engines.node` >= 22.22.0 and `@types/node`); https://github.com/p10ns11y/adaptate/blob/main/package.json (`engines.node` >= 24.0.0 and `@types/node`); https://github.com/p10ns11y/devprofile/blob/main/package.json (`@types/node` and `node scripts/…`) |
| 2 | PostgreSQL: a public Prisma schema uses a PostgreSQL datasource, and the public devprofile persona lists PostgreSQL among key technologies. | https://github.com/p10ns11y/remix-app/blob/main/prisma/schema.prisma (`provider = "postgresql"`, `POSTGRES_DATABASE_URL`); https://github.com/p10ns11y/devprofile/blob/main/src/data/persona/ps-profile-v1.md (Key Technologies includes PostgreSQL); https://github.com/p10ns11y/devprofile/blob/main/src/data/cvdata.toon (skills include PostgreSQL) |
