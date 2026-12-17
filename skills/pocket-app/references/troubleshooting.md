# Troubleshooting

| Symptom | Check |
|---|---|
| Blank view | Use one explicit root, reachable components and complete strings. Read errors and warnings from check --json. |
| Empty table cells | Match SELECT aliases to the exact Table keys, or omit the keys array. |
| RAW_ROWS | Wrap query.rows in a Table, Chart or Records before adding it to a layout. |
| VIEW_COLUMNS | Use exact SQLite result keys. Records needs id and title. Chart needs label and value. |
| HIDDEN_UPDATE | Include the persisted property in the Records query with AS value, AS subtitle or AS badge. |
| STALE_LIST | Run the list query again after a mutation. Keep filters when refreshing. |
| STALE_DETAIL | Refresh the selection-dependent query after the write or reset its selection. |
| REPEATED_FIELD | Place one input once in a shared editor. Put add and edit actions alongside it. |
| SQL_UNKNOWN_COLUMN | Inspect actual columns. Confirm a schema change has been applied to the right folder. |
| SQL_PARAMETERS | Use a literal SQL string, :named placeholders and a matching object with bare keys. |
| Selection has no effect | Bind Records to a declared variable, return id and title, and filter the mutation by id. |
| Values disappear on reload | Verify the write and include the saved fields in the main list query. Test a fresh browser session. |
| Stale UI | Refresh every affected query with @Run after mutation. Clear inputs only after success. |
| SELECTION_FEEDBACK | Keep the Records list independent of its own selection. Use the ID in an UPDATE condition and a separate detail query. |
| CONFLICT | Reread app.oui and inspect the latest revision. Merge changes before retrying. |
| Write timed out | Inspect saved data before retrying. The server may have lost the acknowledgement. |
| Attachment is missing | Store the Upload result including the asset/ prefix and copy the complete folder. |
| INVALID_SCRIPT | Verify the exact filename, extension, UTF-8 content and declared parameter names. The entry must be a regular file under Scripts/. |
| SCRIPT_TRIGGER | Use a top-level Mutation with @Run from a button. A script cannot be an automatic Query. |
| INTERPRETER | Install dependencies for the intended interpreter. Set POCKET_PYTHON to its absolute path and restart the service. |
| SCRIPT_OUTPUT | Write exactly one UTF-8 JSON object to stdout and keep logs on stderr. |
| SCRIPT_FAILED or SCRIPT_TIMEOUT | Check any files already written. Reproduce with synthetic inputs in a copy using the [script guide](scripts.md). |
| Skill has no executable | Use the CLI included by the project skill installer or run npm ci and npm run build in the source checkout. |
| PORT_CONFLICT | The app is already running. Check status and use that URL, or stop the service before choosing a different port. |
| Service disappeared | Use the same app folder and POCKET_APP_HOME for every command. If the host stops background processes, use run in a persistent local terminal. |
