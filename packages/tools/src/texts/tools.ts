import type { TextTable } from "./table.ts";

/** What each tool says it does, and what each of its own parameters is. */
export const TOOL_TEXTS = {
  "tools.aq_project_status.description":
    "Overview of the open AnimaQuill project: its name, frame rate, picture formats and languages; each timeline with its length and its numbers of tracks and clips; its scenes, sounds, assets (with audio=yes or no, tags, and uses, how many clips use each) and shared code files (up to {listed} of each; aq_search finds the rest); the notes of the project from its AGENTS.md, which say how this project looks and is made; whether it can be changed; and how many problems it has. Clips and keyframes are in aq_timeline_read and aq_object_read. Like every result, it starts with the project revision; the tools keep track of it, so no call needs it back.",
  "tools.aq_timeline_read.description":
    "What is on one timeline: one compact line per clip, sorted by start, with its id, name, track, start..end in seconds, what it shows (asset=, scene=, sound=, color=, text=), the transitions at its edges, its effects, and how many properties it sets and how many of them are animated; then the captions, by track, as id start..end and the text in quotes. The result also lists the sections the timeline is made of, its tracks from the back of the picture forward, joins (transitions between two clips that touch) and markers. from and to (seconds) and tracks narrow it; cursor pages through long timelines; without timeline it reads the first timeline of the project. It has no property values or keyframes: every field of a clip is in aq_object_read. The clips it lists count as read for the conflict check of aq_edit. as gives the captions as the text of a subtitle file instead, SRT or WebVTT.",
  "tools.aq_timeline_read.params.timeline":
    "Timeline id, as aq_project_status lists it. Without it, the first timeline of the project.",
  "tools.aq_timeline_read.params.from":
    'Only clips that end after this moment. Seconds as a string, such as "12.5".',
  "tools.aq_timeline_read.params.to":
    'Only clips that start before this moment. Seconds as a string, such as "12.5".',
  "tools.aq_timeline_read.params.tracks": "Only clips on these tracks, by track id.",
  "tools.aq_timeline_read.params.as":
    '"srt" or "vtt": the captions as such a file, with from as its zero.',
  "tools.aq_timeline_read.params.which": 'With as: "text", "second" or, by default, "both".',
  "tools.aq_timeline_read.params.limit":
    "How many clips at most, 1 to {max}; {default} by default.",
  "tools.aq_timeline_read.params.cursor":
    "Where to go on, as the last line of an earlier result of this call says.",
  "tools.aq_object_read.description":
    'Objects of the project by id, with every field as the project format writes it: clips with their source, transitions, effects, properties and keyframes; tracks, sections, joins, markers, notes, scenes, sounds, assets, timelines, or "project" for the project settings. The JSON has the same shape that aq_edit operations take. fields (dotted paths such as "properties.transform.x" or "effects") limits the result to those fields. For a clip that shows a scene, it also lists the properties the scene describes, with their type, unit, range and default; these are the paths property.edit takes. Clip ids are unique only within a timeline; timeline picks one when several timelines have the same id. Up to 20 objects per call; response_format "concise" gives one line per object and a summary of its top-level fields instead of the full JSON. It is what to read before a change that depends on the values or keyframes an object has now; aq_timeline_read only counts them.',
  "tools.aq_object_read.params.ids":
    'Ids of clips, tracks, sections, joins, markers, notes, scenes, sounds, assets or timelines, or "project", 1 to 20.',
  "tools.aq_object_read.params.timeline": "Timeline id, for ids that several timelines have.",
  "tools.aq_object_read.params.fields":
    'Dotted paths to read only these fields, such as "start", "properties.transform.x" or "effects".',
  "tools.aq_object_read.params.response_format":
    '"detailed" gives every field as JSON, "concise" one line per object and its top-level fields; {default} by default.',
  "tools.aq_search.description":
    'Finds objects in the project by id, name, kind or text: clips that show a given asset or scene, tracks, markers, notes (the unfinished ones; a query finds finished ones too), scenes, sounds, assets, files by path, and text inside the code of scenes and sounds (kind "text" answers with path:line and the line). Matching ignores case and finds the query anywhere in the id, name, path, tags or source. Without query it lists everything of the given kinds. Results are compact lines with ids that the other tools take.',
  "tools.aq_search.params.query":
    "Text to find, any case, in ids, names, paths, tags, sources, or the text of code files (kind text).",
  "tools.aq_search.params.kinds": "Only these kinds of objects; every kind but text by default.",
  "tools.aq_search.params.timeline": "Only objects of this timeline, by its id.",
  "tools.aq_search.params.limit": "How many results at most, 1 to {max}; {default} by default.",
  "tools.aq_search.params.cursor":
    "Where to go on, as the last line of an earlier result of this call says.",
  "tools.aq_file_read.description":
    'A code file of the project: the HTML, CSS and JavaScript of a scene (under scenes/<id>/), the code of a sound (under sounds/<id>/), or shared code (under code/); also AGENTS.md, the notes of the project. Lines come numbered as "   12→text"; the numbers are not part of the file. offset (the first line) and limit (how many lines) read a long file in parts. aq_file_write replaces an existing file only if all its lines were read here in this conversation. Project settings, timelines, scenes\' manifests and assets are not files here: they are in aq_object_read.',
  "tools.aq_file_read.params.path":
    'Path of a code file, such as "scenes/title/index.html", as aq_project_status or aq_search lists it, or "AGENTS.md".',
  "tools.aq_file_read.params.offset": "The first line to read, from 1; 1 by default.",
  "tools.aq_file_read.params.limit": "How many lines at most, 1 to {max}; {default} by default.",
  "tools.aq_selection_read.description":
    'What the user points at in the editor: the timeline, the playhead time, the version shown, the selected clips (ids and one line each, as they are now) and the selected transition. The editor keeps these as they were when each message of the user was sent. at "sent" gives them for one message, which is what "this" or "here" in it points at, even after the user selected something else; at "now" gives those of now. One call gives one, such as {"at": "sent"} for the message this task started with, {"at": "sent", "messages_back": 1} for the one before, or {"at": "now"}. Clips selected then and gone since are listed by id. It has only what the user chose to share, and no whole objects: those are in aq_object_read.',
  "tools.aq_selection_read.params.at":
    '"sent": as a message of the user was sent, see messages_back. "now": as the editor is now.',
  "tools.aq_selection_read.params.messages_back":
    'Only with at "sent": which message of the user, counted back from the latest: 0 (the default) is the latest, the one this task started with, 1 the one before it.',
  "tools.aq_guide.description":
    'The AnimaQuill manual: short pages on making a video ("howto/start", "howto/scene-kit", "howto/templates") and on how the editor does things ("howto/keyframes", "howto/times" and more), a reference page for every operation of aq_edit ("ops/<operation>": parameters, result, errors and examples), the types that operations share ("types/…"), the project format ("format/…", in Chinese), and how scene code talks to the editor ("scene-runtime/…"). The pages are for the first time a task or an operation comes up in a conversation: a howto page shows the usual way of the task with examples that work. Without arguments it gives the table of contents.',
  "tools.aq_guide.params.topic":
    'One page, such as "ops/clip.move", "howto/keyframes", "types/ClipSource", "format/animaquill.json" or "scene-runtime/aq"; ":2" after it for its next part. Without topic and query, the table of contents.',
  "tools.aq_guide.params.query":
    "Words to look for in titles and pages; it gives up to 10 topics, each with a line of what it says.",
  "tools.aq_edit.description":
    'Changes the open project with a batch of operations on timelines, sections, tracks, clips, transitions, joins, effects, properties and keyframes, markers, notes, scenes, sounds and assets. It does not change the text of code files; aq_file_edit and aq_file_write do. scene.add and sound.add take the first files of a new scene or sound.\n\nAll operations of one call succeed together or nothing is written, and the batch is one step the user can undo. By default a track that the batch leaves without clips is removed in the same step, unless it has its own settings (a name, lock, hidden, mute, solo or mixer settings) or is the last track of its timeline; to keep an empty track, give it a name. Operations run in order, so a later one can refer to an object that an earlier one created with an id given in the batch, such as "clip_title2". Times are strings in seconds, such as "12.5"; one of three decimals from a result, such as "8.733", means the exact moment it stands for; positions and sizes are in world units, with the origin at the center of the picture. Ids of existing objects come from the reading tools; an id that does not exist fails with not-found. Clips with one link, such as the picture and sound of a video, go together in the editor; an operation changes only the clips it lists.\n\nChanges are checked against what you have read: a change to an object that the user changed after you last read it fails with conflict, and a change to an existing object before anything was read in this conversation fails with not-read; in both cases nothing is written. dry_run: true checks the batch and reports everything it would change or remove, including what uses those objects, without writing. A failed call says which operation failed, why, the correct shape and an example.\n\nThe result lists the objects that changed, the ids of new objects, and the problems this batch introduced or resolved.',
  "tools.aq_edit.params.operations":
    'The operations, run in order as one batch: each one {"op": "<operation>", …its parameters}. 1 to 100.',
  "tools.aq_edit.params.summary":
    "One short sentence for the user on what the batch does, without your reasoning.",
  "tools.aq_edit.params.dry_run":
    "true checks everything and writes nothing, and lists what the batch would change.",
  "tools.aq_edit.params.base_revision":
    "Hardly ever needed: a revision from an earlier result; changes of anything changed since then are refused too. It only adds to the checks of the tools.",
  "tools.aq_edit.params.request_id":
    "Any string of yours: a call sent again with the same one is not run again and gets the same result.",
  "tools.aq_file_edit.description":
    "Changes part of a code file, or of AGENTS.md, by replacing exact text: each edit's old_text must appear exactly once in the file as it is now (without the line numbers that aq_file_read shows), and is replaced with new_text; replace_all replaces every occurrence instead. All edits of one call apply in order and succeed together, or nothing is written. It does not use the file's revision, so the user's edits elsewhere in the same file do not stop it; old_text that is not found is not in the file as it is now, as when that part changed after it was read. The file must exist: aq_file_write creates files. The result shows the changed lines and a syntax check.",
  "tools.aq_file_edit.params.path": 'Path of the code file, such as "scenes/title/index.html".',
  "tools.aq_file_edit.params.edits": "Replacements, applied in order, 1 to 20.",
  "tools.aq_file_edit.params.edits.old_text":
    "Text of the file as it is now, exactly, without the line numbers of aq_file_read; enough of it to be found once.",
  "tools.aq_file_edit.params.edits.new_text": "What replaces it.",
  "tools.aq_file_edit.params.edits.replace_all":
    "true replaces every place old_text is found, at least one.",
  "tools.aq_file_edit.params.request_id":
    "Any string of yours: a call sent again with the same one is not run again and gets the same result.",
  "tools.aq_file_write.description":
    "Creates a code file or replaces all of one. Paths go under scenes/<scene id>/, sounds/<sound id>/ or code/, or are AGENTS.md, the notes of the project that later conversations get; and the scene or sound must exist (scene.add and sound.add in aq_edit create them with their first files). An existing file is replaced only if all its lines were read with aq_file_read in this conversation, and the call fails with file-changed if somebody changed it since. Replacing a whole file also replaces any edits the user made elsewhere in it; aq_file_edit changes only the parts it names. The result includes a syntax check.",
  "tools.aq_file_write.params.path":
    'Path of the file, under scenes/<scene id>/, sounds/<sound id>/ or code/, such as "code/ease.js", or "AGENTS.md".',
  "tools.aq_file_write.params.text": "All of its text.",
  "tools.aq_file_write.params.base_revision":
    "Hardly ever needed: a revision from an earlier result, to also refuse the write if the file changed since then. The file still has to be read first.",
  "tools.aq_file_write.params.request_id":
    "Any string of yours: a call sent again with the same one is not run again and gets the same result.",
  "tools.aq_propose.description":
    'Hands the user a decision and ends the turn: kind "question" shows 2 to 6 short options, and the user can also answer in their own words; kind "plan" shows a plan of the work as a card the user can change before accepting it. Changes later in the same answer are not run; the answer, or the plan as accepted, arrives as the user\'s next message.',
  "tools.aq_propose.params.kind":
    '"question": a choice for the user to make. "plan": the plan of the work, before any change.',
  "tools.aq_propose.params.question": "The question, in one sentence, in the language of the user.",
  "tools.aq_propose.params.options": "2 to 6 concrete answers.",
  "tools.aq_propose.params.options.label": "A short answer the user can pick.",
  "tools.aq_propose.params.options.detail": "What picking it means, in a few words.",
  "tools.aq_propose.params.allow_other":
    "false when the user must pick one of the options; by default they can also answer in their own words.",
  "tools.aq_propose.params.title": "The plan in a few words, in the language of the user.",
  "tools.aq_propose.params.steps": "The steps of the plan, in order, 1 to {max}.",
  "tools.aq_propose.params.steps.text": "What the step does, in one line.",
  "tools.aq_propose.params.steps.from": 'Where it starts, seconds as a string such as "4".',
  "tools.aq_propose.params.steps.to": "Where it ends, seconds as a string.",
  "tools.aq_propose.params.length": "How long the result is, seconds as a string.",
  "tools.aq_propose.params.style": "The look and feel, in a few words.",
  "tools.aq_render_frames.description":
    'Renders frames of a timeline as the export renders them, running the code of the scenes: what a change did to the picture, or what a scene looks like before it is changed. The text after the pictures says what is wrong: errors the code threw, with file and line, and what is measured in the picture: text that overlaps other text, is cut off, off the picture, near its edge, behind a canvas, too small or faint, or in a missing font. After that come the clips on each frame, back to front, with id, name, box in world units, share of the picture, opacity and how far each goes past the edges, and the text elements of HTML scenes with their box. What is not measured, such as text over a drawing or whether it looks good, only the picture shows. A frame that cannot be rendered whole, as without the file of an asset, gives an error with the reason and no picture.\n\ntimes gives a picture of each moment. range with count is an overview: count frames evenly spread over the range, each over its time, up to 12 in a picture. motion is up to 2 seconds frame by frame in one picture, with where each moving element is at each frame and how much of the picture changed. region is a part of the picture at the full size of a picture: scenes are drawn sharp, videos and images scaled up. annotate draws on the picture a box with the id and name of each clip (true) or of the clips given, red where one goes past an edge. compare gives, for each time, the frame before, the frame now and a picture where the changed pixels are red, with the share of pixels that changed: "task_start" is the project as this task started, and a revision is the project as an earlier result of this conversation started (its rev line). size small, medium or large is 512, 1024 or 1568 pixels on the longer side; a 1024×576 picture costs about 790 tokens; without size, the size the user set. A model that cannot see pictures gets the text only. Rendering waits while the user plays or exports and while the editor page is in the background; that wait is no failure.',
  "tools.aq_render_frames.params.times":
    'Moments to render, 1 to {max}, seconds as strings such as "12.5"; each gives a picture. Not with range or motion.',
  "tools.aq_render_frames.params.range":
    'An overview: {"from": "0", "to": "30"}, seconds as strings; count frames evenly spread from from, up to 12 in a picture. Not with times, motion, region or compare.',
  "tools.aq_render_frames.params.count":
    "How many frames an overview has, 2 to {max}; 12 by default. Only with range.",
  "tools.aq_render_frames.params.motion":
    'How things move: {"from": "2", "to": "2.5"}, at most 2 seconds: every frame of a short stretch, and 12 spread over a longer one, in one picture. Not with times, range, region or compare.',
  "tools.aq_render_frames.params.safe":
    'Which margin text is measured against: "title" is 5% on every side, "douyin" is what the buttons and words of a Douyin video cover, "none" is no margin. Without it, the safe area of the project, or only text that nearly touches an edge.',
  "tools.aq_render_frames.params.timeline":
    "Timeline id, as aq_project_status lists it. Without it, the first timeline of the project.",
  "tools.aq_render_frames.params.version":
    "Picture format id, as aq_project_status lists it, for that version of the picture. Without it, the first format.",
  "tools.aq_render_frames.params.size":
    '"small" (512 pixels on the longer side), "medium" (1024) or "large" (1568). Without it, the size the user set, medium by default.',
  "tools.aq_render_frames.params.region":
    'A part of the picture to render at the full size of a picture, in world units: {"x": -960, "y": 0, "width": 960, "height": 540} is the bottom left quarter of a 1920×1080 picture; x and y are its top left corner, from the center of the picture.',
  "tools.aq_render_frames.params.annotate":
    "true draws a box with the id and name of every clip on the picture; a list of clip ids draws only those, 1 to 20.",
  "tools.aq_render_frames.params.compare":
    '"task_start", or a revision such as "k3x9:42" from the rev line of an earlier result of this conversation: each time is rendered as the project was then and as it is now, with what differs. At most 4 times.',
  "tools.aq_audio_analyze.description":
    "Mixes a part of a timeline as the export mixes it, mute and solo included, and measures it. Nothing is played to the user. loudness gives the integrated loudness in LUFS and the loudest 3 seconds (short-term max), as EBU R128 measures them, the true peak in dBTP (between samples too) and the sample peak in dBFS. For orientation: online video and streaming aim at about -14 LUFS integrated with the true peak at or below -1 dBTP; broadcast (EBU R128) at -23 LUFS. silence gives each stretch below -50 dBFS for 0.3 s or longer. clipping gives each place where samples stay at full scale for 3 samples or more, or go over it. envelope gives where the sound is loudest, its attack (from 10% to 90% of its peak) and its decay (from the peak to 40 dB below it): check a short sound made by code with it. clip measures that clip alone over its time on the timeline, as if nothing else sounded. Times in the result are seconds on the timeline. A part that cannot be mixed whole gives an error with the reason and no numbers.",
  "tools.aq_audio_analyze.params.range":
    'The part to measure: {"from": "0", "to": "30"}, seconds as strings, at most 600 seconds long. Without it, the whole timeline, or the time of clip on it.',
  "tools.aq_audio_analyze.params.timeline":
    "Timeline id, as aq_project_status lists it. Without it, the first timeline of the project.",
  "tools.aq_audio_analyze.params.version":
    "Picture format id, as aq_project_status lists it; the sound of every format is the same today. Without it, the first format.",
  "tools.aq_audio_analyze.params.clip":
    "A clip id: measures only that clip, as if nothing else sounded, such as a sound made by code.",
  "tools.aq_audio_analyze.params.what":
    'Which measures: "loudness", "silence", "clipping", "envelope". By default loudness, silence and clipping; with clip, loudness, clipping and envelope.',
  "tools.aq_export.description":
    "Exports the video to a new file, in the exports folder of the project or in the downloads; no file is written over. Without parameters: the whole first timeline as the project has it, MP4, the sound at -14 LUFS. An export goes on by itself: a call answers once it is done, or after wait seconds with how far it is. The result gives the file, its size, length and loudness, and what to look at, with times: black, frozen or silent stretches, clipped sound, text that runs off the picture, scenes whose code failed. aq_guide howto/export has what fits which platform.",
  "tools.aq_export.params.action":
    '"start" (default); "status" waits for one that runs; "cancel" stops it; "check" looks the video over the same way without a file.',
  "tools.aq_export.params.preset":
    '"project" (default): as it is; "720p" to "4k": the same shape at that size; "vertical" 1080x1920 (Douyin, Shorts), "portrait" 1080x1440 (Xiaohongshu), "landscape" 1920x1080 (Bilibili), "square" 1080x1080.',
  "tools.aq_export.params.width": "Pixels, with height; in place of a preset.",
  "tools.aq_export.params.height": "Pixels, with width.",
  "tools.aq_export.params.fit":
    'For another shape than the project\'s: "crop" (default) cuts off the sides, "bars" adds black, "blur" the picture blurred.',
  "tools.aq_export.params.fps": "Without it, as the project.",
  "tools.aq_export.params.quality": '"standard" by default.',
  "tools.aq_export.params.loudness": "false keeps the loudness of the mix.",
  "tools.aq_export.params.range": "Seconds as strings; without it, the whole timeline.",
  "tools.aq_export.params.name": "Of the file, without its ending; a taken one gets a number.",
  "tools.aq_export.params.timeline": "Timeline id; without it, the first.",
  "tools.aq_export.params.version": "Picture format id (aq_project_status).",
  "tools.aq_export.params.export":
    "For status and cancel: the id an earlier call gave; without it, the last one.",
  "tools.aq_export.params.wait": "Seconds to wait before it answers, 0 to {max}; 25 by default.",
  "tools.aq_check_run.description":
    "Runs the scenes and sounds whose code changed in this conversation and did not run since, at their first, middle and last frame, and lists what is wrong with the project: errors the code threw, with file and line, files that do not fit the format, references to missing things, values that do not fit what a scene describes, empty stretches at the end or between clips, what its frames show to be wrong (not contrast with other clips), and things this editor version cannot show. What did not run is listed with why. It also says where playback of the open timeline dropped frames, and why. It is for the end of a set of changes, and again after a fix of what it found: aq_edit results already include the problems that come from the project data alone. A fix line is an aq_edit operation that solves it. How the picture looks is for aq_render_frames.",
  "tools.aq_check_run.params.checks":
    '"format": whether every document fits the project format; "problems": the code that runs and all problems the editor knows of. Both by default.',
  "tools.aq_check_run.params.run":
    '"changed" (the default): what changed in this conversation and did not run since; "all": every scene and sound on a timeline, 20 at most; "none": nothing runs, only what is known already.',
  "tools.aq_check_run.params.severity": "Only problems of these kinds.",
  "tools.aq_check_run.params.subject": "Only problems of this object id or file path.",
  "tools.aq_check_run.params.limit": "How many problems at most, 1 to {max}; {default} by default.",
  "tools.aq_check_run.params.cursor":
    "Where to go on, as the last line of an earlier result of this call says.",
  "tools.aq_agents_list.description":
    "The other conversations of this project, and AI tools on this computer connected to it: each with the name aq_send takes, whether it runs, waits for the user or is idle, what it does now, what it changed last, and whether it takes messages.",
  "tools.aq_send.description":
    "Sends words to another conversation of this project, or an AI tool on this computer, by its name from aq_agents_list or its aq://agent/ address. One that runs reads it after its next tool call, an idle one starts a turn with it, an AI tool reads it with its next call. Its answer, if any, comes as a message to you. It cannot approve or decide anything for the user.",
  "tools.aq_send.params.to": "The name aq_agents_list gives, or an aq://agent/ address.",
  "tools.aq_send.params.message":
    "At most {max} characters. It cannot see your conversation: say what you need and why.",
  "tools.aq_agents_notify.description":
    "Tells you once, with a message, when another conversation is next idle (its turn over, nothing waiting), within 12 hours: rather than asking again and again.",
  "tools.aq_agents_notify.params.to": "The name aq_agents_list gives, or an aq://agent/ address.",
} satisfies TextTable;
