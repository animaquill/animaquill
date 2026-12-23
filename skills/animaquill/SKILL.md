---
name: animaquill
description: Work on an AnimaQuill video project (a folder with animaquill.json, open in the AnimaQuill editor) through the aq_ tools of the animaquill MCP server - put scene clips on a timeline and animate them with keyframes, space clips out on the beats, fix what aq_check_run reports, change the HTML, CSS and JavaScript of scenes. Use when the user asks to edit, animate, time or fix an AnimaQuill project.
license: AGPL-3.0-only
---

# Working on an AnimaQuill project

An AnimaQuill project has timelines of clips, HTML scenes, sounds made by code, and the assets they use, in a folder with `animaquill.json` at its top. The `animaquill` MCP server (`npx -y animaquill@latest mcp`, started in the project folder) has the tools for it. They run in the AnimaQuill editor the user has open in the browser. While no editor has the project open, the tools that only read answer from the files of the folder, with a first line that says so and gives the address the project opens at; a change, a frame or a sound needs the editor, and the first such call opens it in the browser, where the user may have to click 连接 and allow it. In Claude Code they show as `mcp__animaquill__aq_edit` and so on; this skill calls them by their own names.

## How changes are made

- Timelines, tracks, clips, keyframes, transitions, effects and markers change with `aq_edit`, one batch of operations at a time. Writing the JSON files of the project yourself skips the checks: a file that does not fit the format stays out of the editor (results then say which file, and where in it), and a change the editor makes at the same time can be lost.
- Code of scenes and sounds, under `scenes/`, `sounds/` and `code/`, is text. `aq_file_edit` changes it by replacing exact text, as your own file tools do.
- `aq_edit` and the file tools check what they change against what you read: read an object (`aq_timeline_read`, `aq_object_read`, `aq_file_read`) before you change it, and again after a result says that somebody else changed it.
- Each batch of `aq_edit` is one step that the user can undo in the editor. Changes that belong together go in one batch.
- `aq_check_run` runs the scenes and sounds whose code changed, and lists what is wrong with the project, with the file and line of what the code threw. After you fix what it reports, call it again.
- `aq_render_frames` shows frames as they export and says what is wrong in them, such as text that overlaps or is cut off; its `motion` shows how things move. `aq_audio_analyze` measures the sound. All three need the editor in the front tab.
- The manual is `aq_guide`: a page for every operation (`ops/clip.add`), pages on making a video (`howto/start`, `howto/scene-kit`, `howto/templates`), how-to pages (`howto/keyframes`, `howto/times`, `howto/scene-code`), the project format (`format/...`) and the scene runtime (`scene-runtime/...`).

## How it should look

You are also the designer. When the user asks for a video and leaves the look open, commit to one clear style that fits the subject and carry it through every scene.

- Before you write a scene from nothing, read `howto/start` and `howto/scene-kit` in `aq_guide`, and take a template (`howto/templates`) where one fits. Draw yourself what the subject needs.
- One idea per scene. The drawing explains it; the words name it. Keep a line of text on screen long enough to read.
- Something is on screen from the first frame. Give each scene a build, a hold and a way out, and let the motion show the idea instead of decorating it.
- Use real hierarchy in size and weight, one main color and one accent, and space at the edges.
- When you settle a style with the user, add it in a few lines to the project's `AGENTS.md`, under "This project", for the next conversation. `aq_project_status` shows those notes; they go before what is said here.

## Start

1. `aq_project_status` for what the project is and the notes on how it looks, then `aq_timeline_read` for the timeline you work on.
2. Do the task with the procedure that fits it:
   - [Put a scene clip on the timeline and animate it](references/scene-clip-keyframes.md)
   - [Space clips out on the beats](references/stagger-on-beats.md)
   - [Fix what the check reports](references/fix-check-problems.md)
   - [Change the code of a scene](references/scene-code.md)
3. `aq_check_run`, and tell the user what changed, by the names of the objects.

The project's own `AGENTS.md`, where it has one, says how this project is done: its style, its fonts, what to keep. It goes before the general ways here.
