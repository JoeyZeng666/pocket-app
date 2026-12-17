# A working list

Use the CLI to initialize a folder and apply these two files together. Store the drafts outside the app.

```sql
CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, body TEXT NOT NULL CHECK(length(trim(body)) > 0));
```

```oui
root = App([heading, form, notesList, actions], "Pocket notebook")
heading = Text("Notes", "title")
$body = ""
$selected = 0
form = Card([field, addButton], "New note")
field = Input("Note", $body)
addButton = Button("Add", Action([@Run(addNote), @Run(notesData), @Reset($body)]))
notesList = Records(notesData.rows, $selected, "Add the first note")
actions = $selected > 0 ? Stack([updateButton, deleteButton], "row") : null
updateButton = Button("Replace with input", Action([@Run(updateNote), @Run(notesData), @Reset($body), @Reset($selected)]), "secondary")
deleteButton = Button("Delete", Action([@Run(deleteNote), @Run(notesData), @Reset($selected)]), "danger")
notesData = Query("SELECT id, body AS title FROM notes ORDER BY id DESC", {}, {rows:[]})
addNote = Mutation("INSERT INTO notes(body) VALUES (trim(:body))", {body:$body})
updateNote = Mutation("UPDATE notes SET body=trim(:body) WHERE id=:id", {body:$body, id:$selected})
deleteNote = Mutation("DELETE FROM notes WHERE id=:id", {id:$selected})
```

Smoke test by adding two different notes, selecting one, replacing its text and reloading. The other note must remain intact.
