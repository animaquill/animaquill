# Parts

What every panel of the editor is made of. They only take values and callbacks: nothing here knows of
projects, commands or the workbench. All of them, in every state, are on `/parts.html` of the
development server (`?theme=light`, `?size=large`).

| For                                                    | Use                                            |
| ------------------------------------------------------ | ---------------------------------------------- |
| Something to do                                        | `Button`                                       |
| The same with only an icon, in a bar                   | `IconButton`; its label shows in a bubble      |
| On or off, at once                                     | `Switch`                                       |
| A box to tick in a list or a form, or "some of them"   | `Checkbox`                                     |
| One of two to five short words or icons                | `Segmented`                                    |
| One of more, or of longer ones                         | `Select`                                       |
| Which page a place shows                               | `Tabs`                                         |
| A number                                               | `NumberField`, with a slider where it has ends |
| A value found by eye or ear, without its number        | `Slider`                                       |
| A line of text                                         | `TextField`                                    |
| A list of things to do, from a button or a right click | `Menu`, `PopupMenu`                            |
| What a control is for                                  | `Tip`: the name, a short line, the keys        |
| A little more than that, beside what it is about       | `Bubble`                                       |
| A question that has to be answered first               | `Dialog`                                       |
| A group that folds up                                  | `Section`                                      |
| A place with nothing in it yet                         | `Empty`: one line and the button that fills it |
| How far something is                                   | `Progress`                                     |
| A clip, file or value named in a line of words         | `Chip`                                         |
| What AI is doing                                       | `Signal`                                       |
| What AI changed and nobody has looked at yet           | `AiMark` around it, `AiNew` in a list          |
| The mark of the app                                    | `Logo`                                         |

## Which button

- `primary`: what most people came to do; at most one where people look.
- `ai`: sets AI to work, and nothing else does. AI's colours are not for anything people do.
- `secondary`: the rest. `bare`: in a row where a box each would be too much.
- `danger`: takes something away for good. Give it a dialog whose focus is on the way out.

## Rules

- A change people drag is shown through `onPreview` and kept through `onCommit` once they let go: one
  step to undo. `Esc` calls `onCancel`, and what was there comes back.
- Rows of choices are one stop for Tab, and the arrows move in them (`roving.ts`). In a bar of the
  editor, a `Segmented` is `passing`: after a click the arrows step through the frames again.
- A `Dialog` goes away on Escape and on a click beside it. Where that click would lose work, such as
  stopping an export, it is `outside={false}`.
- The line around what has the focus is outside of it. Where a scroll area or a row would cut it off,
  give it `outline-offset: -2px`.
- `Select` is the list of the browser in our colours: its keys, its reading aloud, typing the first
  letters and room outside of the panel come with it, and where a browser cannot colour it, it still
  works.
- A `label` is always there, also where nothing shows it. Words come from the caller, through i18n.
- Colours, radii and sizes come from `theme/tokens.css`. If a panel needs a part to look different,
  add a kind here instead of overriding it from outside.
