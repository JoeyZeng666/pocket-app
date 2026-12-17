# PocketApp component reference

One UTF-8 assignment per line. Forward references work. Use double-quoted strings. Optional positions below end in `?`. Pass `null` to skip a position. Each identifier must be unique.

```text
App(children[], eyebrow?)
Stack(children[], direction?)               column | row
Grid(children[], columns?)                  default 2
Card(children[], title?, subtitle?)
Text(text, variant?)                        body | muted | title | heading | danger | success
Metric(label, value, caption?, tone?)       plain | accent | warm
Progress(value, max, label?)
Button(label, action, variant?)             primary | secondary | danger | ghost
Input(label, $value, type?, placeholder?)   text | textarea | number | date | time | month | search | email | password
Select(label, $value, options[])            string options
Upload(label, $value, kind?)                file | photo
Image(path, alt?)                           local asset path
Cover(path, title, eyebrow?, caption?, badge?)
Download(path, label)                       local asset download
Video(path, label?)                         local MP4 player
CalendarLink(rows, label)                   iCalendar download
Table(rows, keys?, emptyMessage?)
Records(rows, $selectedId, emptyMessage?, layout?)   list | tiles
Chart(type, rows, title?)                   donut | bar | line
```

- Declare inputs as `$text = ""`. Even number inputs produce strings. Initialize a Select to an offered option. Reuse controls for add/edit if the labels are identical.
- `Table(data.rows)` infers keys from SQL aliases in order. An explicit keys array must exactly match case, including spaces.
- `Records(data.rows, $id)` renders one clickable row per record. Select a stable `id`, a string `title`, and optional `subtitle`, `value`, `image`, `badge` aliases. Clicking stores the original ID type. To fill a form from the selected record, use a separate query filtered on `:id`, and `@Set($title, detail.rows[0].title)` on an edit button. Use `@Count(detail.rows) > 0 ? edit : null` to hide it until a row exists.
- Chart data has string `label` and numeric `value`. Donut uses nonnegative values. Format currency in a separate display expression so chart values stay numeric.
- `Action([@Run(save), @Run(list), @Reset($name)])` executes in order, stopping on failed mutation. `@Run` takes a statement name. Set a field with `@Set($field, value)`.
- Use Query and Mutation only as top-level statements. Keep `$state` for ephemeral UI. Persist durable values with SQL.
- For a declared script, use `transform = Mutation("Scripts/transform.mjs", {path:$file})` and `Button("Transform", Action([@Run(transform)]))`. Check `transform.status == "success"` before rendering `transform.data`. See the [script contract](scripts.md).
- Clicking an image opens its full preview and a local download link. For photo inputs use `Upload("状态照片", $photo, "photo")` to restrict the picker to JPEG, PNG and WebP. Always verify the actual content in the script.
- A `Cover` displays a local panoramic image and text. Use `Records(photos.rows, $chosen, "暂无照片", "tiles")` for image selections. The same row keys apply. After export, `Download(rendered.data.path, "下载文件")` saves a local asset directly.

- `CalendarLink(events.rows, "添加到日历")` generates a local `.ics` file for the user to import. Return `id` (stable, unique 1–128 character string containing ASCII letters, digits, dot, dash or underscore), `title`, `start` and `end`. Times use `YYYY-MM-DDTHH:mm` without a time zone. End must be after start.
- `Video(movie.data.path, "预览视频")` plays an MP4 from `asset/`. Return an H.264 MP4 with fast start for broad playback. Include a Download action for browsers without the codec.
