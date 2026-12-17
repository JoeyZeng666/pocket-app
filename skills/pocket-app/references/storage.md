# Storage and lifecycle

Each database operation contains one SQL statement. Queries run when mounted and when parameters change. Mutations run only from actions. A [script mutation](scripts.md) uses a separate JSON contract.

```oui
filterData = Query("SELECT id, name AS title, path AS image, price AS value FROM items WHERE name LIKE '%' || :term || '%' ORDER BY id DESC", {term:$search}, {rows:[]})
saveItem = Mutation("INSERT INTO items(name, path, price) VALUES (:name, :file, CAST(:amount AS REAL))", {name:$name, file:$path, amount:$amount})
```

Use named parameters on values, never interpolate user input into SQL. Only strings, finite numbers, booleans and null may be bound to SQL. Every :name requires a matching key. Result fields are rows, changes and lastInsertRowid. Prefer `RETURNING id` when the exact affected key matters, especially for upserts and WITHOUT ROWID tables. Cap large results with LIMIT and pagination. Maximum 10,000 rows, 8 MiB result budget, 8 seconds per statement in the server.

Store money in integer cents with `CAST(round(CAST(:amount AS REAL)*100) AS INTEGER)`. Format display with `printf('%.2f', cents/100.0)`. Use ISO dates, local month defaults such as `coalesce(nullif(:month,''), strftime('%Y-%m','now','localtime'))`, and `coalesce(sum(cents),0)` for empty aggregates. Add database constraints for invalid inputs.

`Upload("Receipt", $path)` stores bytes in asset/ and binds an opaque relative path. Save the path with SQL. Supported extensions are PNG, JPG, JPEG, WebP, GIF, MP4, PDF and TXT up to 12 MiB. Removing a row leaves the file available for other references. Keep absolute paths and remote URLs out of apps.

For evolution use CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS and ALTER TABLE ADD COLUMN. The apply command requires IF NOT EXISTS on CREATE. Check existing columns with inspect before using ALTER. Avoid positional INSERT without explicit column names. Destructive migrations need explicit user intent and backup. Credentials stay outside the folder. Stop active writers before copying a folder.

Revisions change when source text, the database file identity or SQLite schema version changes. Row writes keep the same revision. Read it from `inspect` and pass it unchanged to `apply`. The CLI saves the previous UI on publish and also snapshots SQLite before schema changes outside the app. Use `pocket-app history <dir> --json` to locate them. Back up script entries and attachments separately. For disposable tests set POCKET_APP_HOME to a private scratch directory first. Before sharing a template review SQL defaults, UI literals and scripts for private information.

After each write, explicitly refresh every query used as input to a later script. A query refetch in the same action plan may still expose the previous result. Local MP4 outputs may be up to 256 MiB. The upload limit remains 12 MiB.
