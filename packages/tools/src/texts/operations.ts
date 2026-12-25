import type { TextTable } from "./table.ts";

/**
 * What AI reads about each operation of aq_edit. In the list of tools: `summary`, the description
 * of the operation's branch of the schema, and words for a parameter where it means something else
 * in this operation than `PARAM_TEXTS` says (`params.<name>`). In the manual only, on the page
 * "ops/<operation>" that aq_guide gives: `description`, `fields.<path>` for a parameter or a field
 * inside one (a dotted path, without the places of lists), `errors.<code>` for why the operation
 * gives an error of its own, and `examples` (the first the simplest; their ids come from the sample
 * project, packages/schema/fixtures/v1, and each one runs on it, the tests hold them to that). They
 * say what is so: what an operation does, takes, gives back and refuses, and why.
 */
export const OPERATION_TEXTS = {
  "ops.project.rename.summary": "renames the project",
  "ops.project.rename.description":
    "Sets the name of the project, as animaquill.json has it and the editor shows it. The id of the project stays as it is.",
  "ops.project.rename.examples": [
    { title: "A new name for the project", params: { name: "What atoms are" } },
  ],

  "ops.project.setFrameRate.summary": "sets the frame rate the timeline counts frames by",
  "ops.project.setFrameRate.description":
    'Sets fps of animaquill.json, the editing frame rate: the ruler counts frames by it and drags land on its frames. Times in the project stay as they are, because they are exact seconds, not frame numbers. Each picture format has an export frame rate of its own, which this leaves as it is. A frame rate is a string, such as "30", "25" or "30000/1001", at most 1000.',
  "ops.project.setFrameRate.examples": [
    { title: "25 frames a second", params: { fps: "25" } },
    { title: "The NTSC rate of 29.97", params: { fps: "30000/1001" } },
  ],

  "ops.project.setDescription.summary": "sets the description of the project",
  "ops.project.setDescription.description":
    "Sets description of animaquill.json: what the project is about, in the words of people. The start page shows it on the card of the project. An empty or blank text takes the description away. At most 5000 characters; the start page shows the first 300.",
  "ops.project.setDescription.examples": [
    {
      title: "A description",
      params: { description: "A two-minute explainer about atoms, landscape and vertical." },
    },
  ],

  "ops.project.setCredits.summary": "sets the credits of the project",
  "ops.project.setCredits.description":
    "Sets credits of animaquill.json, as a whole list: each credit has a role (what was done, may be empty) and a name (not empty). The editor only keeps them; no export shows them. An empty list takes them all away. At most 100 credits, each role and name at most 100 characters.",
  "ops.project.setCredits.fields.credits.role": 'What was done, such as "Music"; may be empty.',
  "ops.project.setCredits.fields.credits.name": "Who did it, not empty.",
  "ops.project.setCredits.examples": [
    {
      title: "Two credits",
      params: {
        credits: [
          { role: "Director", name: "Lin" },
          { role: "Music", name: "Sample author" },
        ],
      },
    },
  ],

  "ops.project.setFormats.summary": "sets the picture formats, the first the master",
  "ops.project.setFormats.description":
    "Sets formats of animaquill.json, as a whole list of at least one: each has id, name, width and height in pixels, fps (the export frame rate) and may have safeArea (fractions of each side that platforms cover, 0 to 1). The first one is the master: the preview and AI read it, and its aspect ratio decides how wide the stage is (the short side is 1080 world units at any size, so a size of the same ratio changes no position). Positions stay as they are when the ratio changes, so content near the edges can end up outside of the picture. A format left out of the list takes the files that are only about it along in the same step; the result lists them as filesRemoved, and dry_run lists them without changing anything. A format whose id changes is one taken away and another added: its files go, so a format keeps its id when it is renamed or resized. The same id twice fails. At most 16 formats, sides of at most 16384 pixels, frame rates of at most 1000, names of at most 100 characters; top and bottom of a safe area together, and left and right, leave some of the picture.",
  "ops.project.setFormats.fields.formats.id":
    "Id of the format; aq_render_frames takes it as version.",
  "ops.project.setFormats.fields.formats.name": "Name people see.",
  "ops.project.setFormats.fields.formats.width": "Width in pixels, a whole number above 0.",
  "ops.project.setFormats.fields.formats.height": "Height in pixels, a whole number above 0.",
  "ops.project.setFormats.fields.formats.fps":
    'Frame rate it is exported at, such as "30" or "30000/1001".',
  "ops.project.setFormats.fields.formats.safeArea":
    "Fractions of the picture, 0 to 1, that a platform covers on each side: top, right, bottom, left. The preview can show it; exports do not change.",
  "ops.project.setFormats.fields.formats.safeArea.top": "Fraction covered at the top, 0 to 1.",
  "ops.project.setFormats.fields.formats.safeArea.right": "Fraction covered at the right, 0 to 1.",
  "ops.project.setFormats.fields.formats.safeArea.bottom":
    "Fraction covered at the bottom, 0 to 1.",
  "ops.project.setFormats.fields.formats.safeArea.left": "Fraction covered at the left, 0 to 1.",
  "ops.project.setFormats.errors.invalid-value":
    "The manifest with these formats does not fit the project format, such as two formats with one id (the error names the place).",
  "ops.project.setFormats.examples": [
    {
      title: "The master in 4K, the vertical format as it is",
      params: {
        formats: [
          { id: "landscape", name: "Landscape", width: 3840, height: 2160, fps: "30" },
          {
            id: "vertical",
            name: "Vertical",
            width: 1080,
            height: 1920,
            fps: "30000/1001",
            safeArea: { top: 0.1, right: 0.15, bottom: 0.2, left: 0 },
          },
        ],
      },
    },
    {
      title: "Only the landscape format: what is only about the vertical one goes along",
      params: {
        formats: [{ id: "landscape", name: "Landscape", width: 1920, height: 1080, fps: "30" }],
      },
    },
  ],

  "ops.project.setLanguages.summary": "sets the languages, the first the master",
  "ops.project.setLanguages.description":
    'Sets languages of animaquill.json, as a whole list of at least one: each has id (a language tag such as "en" or "zh-CN") and name. The first one is the master. A language left out of the list takes the files that are only about it along in the same step; the result lists them as filesRemoved, and dry_run lists them without changing anything. A language whose id changes is one taken away and another added: its files go, so a language keeps its id when it is renamed. The same id twice fails. At most 64 languages, names of at most 100 characters.',
  "ops.project.setLanguages.fields.languages.id": 'Language tag, such as "en" or "zh-CN".',
  "ops.project.setLanguages.fields.languages.name": "Name people see.",
  "ops.project.setLanguages.errors.invalid-value":
    "The manifest with these languages does not fit the project format, such as two languages with one id.",
  "ops.project.setLanguages.examples": [
    {
      title: "Another name for English",
      params: {
        languages: [
          { id: "zh-CN", name: "Chinese" },
          { id: "en", name: "English (US)" },
        ],
      },
    },
  ],

  "ops.project.setCover.summary": "sets the moment the cover of the project shows",
  "ops.project.setCover.description":
    "Sets cover of animaquill.json: a moment of a timeline that the start page makes the picture of the project from. The moment is before the end of the timeline. null takes it away, and the start page uses a moment of its own choosing.",
  "ops.project.setCover.fields.cover": '{"timeline":"<timeline id>","time":"<seconds>"}, or null.',
  "ops.project.setCover.fields.cover.timeline": "Timeline id (aq_project_status).",
  "ops.project.setCover.fields.cover.time": 'Seconds from the start of the timeline: "2.5".',
  "ops.project.setCover.errors.not-found": "There is no timeline with this id in the project.",
  "ops.project.setCover.errors.invalid-value":
    "The moment is at the end of the timeline or after it (the error gives the length).",
  "ops.project.setCover.examples": [
    { title: "The frame at 2.5 seconds", params: { cover: { timeline: "main", time: "2.5" } } },
    { title: "No frame chosen", params: { cover: null } },
  ],

  "ops.timeline.setBackground.summary": "sets the background color of a timeline",
  "ops.timeline.setBackground.description":
    "Sets background of a timeline: what shows where no clip or transition covers the picture, in the preview and in exports. null takes it away, which is black.",
  "ops.timeline.setBackground.errors.not-found": "There is no timeline with this id.",
  "ops.timeline.setBackground.examples": [
    { title: "A dark blue background", params: { timeline: "main", background: "#101830" } },
    { title: "Back to black", params: { timeline: "main", background: null } },
  ],

  "ops.timeline.setDefault.summary": "makes a timeline open first",
  "ops.timeline.setDefault.description":
    "Puts a timeline first in timelines of animaquill.json: it opens by default and stands for the project. The others keep their order. The timeline already first changes nothing.",
  "ops.timeline.setDefault.errors.not-found": "There is no timeline with this id in the project.",
  "ops.timeline.setDefault.examples": [
    { title: "Open the highlights first", params: { timeline: "highlight" } },
  ],

  "ops.asset.update.summary": "renames an asset or changes its tags",
  "ops.asset.update.description":
    "Changes the name or the tags of an asset of assets.json. Clips that use the asset stay on it. Where its file is and what the file is (path, hash, size, media info) only the user changes. aq_project_status and aq_search list assets with their ids.",
  "ops.asset.update.fields.changes.name": "New name, not empty.",
  "ops.asset.update.fields.changes.tags":
    "Words to find it by, each 1 to 40 characters, at most 30, each one once; they take the place of the tags it had, and an empty list takes them all away.",
  "ops.asset.update.errors.not-found": "There is no asset with this id.",
  "ops.asset.update.errors.invalid-value":
    "The asset with these changes does not fit the project format.",
  "ops.asset.update.examples": [
    {
      title: "A new name for an asset",
      params: { asset: "interview", changes: { name: "Interview, take 2" } },
    },
    {
      title: "Tags of an asset",
      params: { asset: "logo", changes: { tags: ["brand", "intro"] } },
    },
  ],

  "ops.asset.remove.summary": "removes an asset, and with withUses the clips that use it",
  "ops.asset.remove.description":
    "Takes an asset out of assets.json; its file stays in the project folder. While clips use it, it fails with asset-in-use, unless withUses is true: then those clips go in the same step, with the joins at their edges. While code refers to it with aq.asset, or text or code is in the font it is, it fails with asset-in-use whatever withUses says; replaceWith, the name of another font, first has all text in that font use the other one. dry_run lists everything it would remove.",
  "ops.asset.remove.params.replaceWith": "For a font: another for its texts, by name.",
  "ops.asset.remove.errors.invalid-value": "replaceWith names the font that goes.",
  "ops.asset.remove.errors.unknown-font": "There is no font by the name in replaceWith.",
  "ops.asset.remove.errors.not-found": "There is no asset with this id.",
  "ops.asset.remove.errors.asset-in-use":
    "Clips use the asset and withUses is not true, or the code of a scene refers to it (the error names the file).",
  "ops.asset.remove.examples": [
    { title: "An asset that no clip uses", params: { asset: "font-sans" } },
    {
      title: "An asset and the clips that use it",
      params: { asset: "raw-footage", withUses: true },
    },
  ],

  "ops.scene.add.summary":
    "creates a scene (HTML, CSS and JavaScript that draw a picture) with its files",
  "ops.scene.add.description":
    'Creates the folder scenes/<id>/ with the manifest of the scene (scene.json) and its first files, as one step. manifest.entry is the file that starts it, an .html, .js or .mjs file, and has to be one of files. manifest.runtime is the version of the scene runtime the code is written for: 1 in this editor. files maps paths inside the folder to their text: scenes hold text only, pictures are assets, which the code gets with aq.asset, and CSS names a font of the project or of the editor directly. A file is at most 8 MiB. Each param of the manifest is a property param.<param id> of the clips that show the scene. Clips show it with source {"kind":"scene","scene":"<id>"}; clip.add can come in the same batch. Later changes of its code are for aq_file_edit and aq_file_write.',
  "ops.scene.add.fields.template":
    "Id of a template; the scene gets a copy of its files. The result lists its params, its files and how long its clip is best.",
  "ops.scene.add.fields.params":
    'Words and colors of the template, by the id of the param, such as {"title":"…","theme":"paper"}. They become its defaults; what is left out stays as in the template.',
  "ops.scene.add.fields.files":
    'Path in the folder of the scene → text of the file, such as {"index.html":"<!doctype html>…","main.js":"…"}. Paths are relative, with / between folders; scene.json is the manifest, no file.',
  "ops.scene.add.errors.id-taken": "There is a scene with this id already.",
  "ops.scene.add.errors.invalid-value":
    "A path of files is no path of a code file in the folder of the scene, such as scene.json.",
  "ops.scene.add.errors.not-found":
    "A file would go in the folder of a scene or sound that is not there.",
  "ops.scene.add.errors.file-too-large": "A file is larger than 8 MiB.",
  "ops.scene.add.errors.path-taken":
    'Two of files need the same place: a file where another one needs a folder, as "a" and "a/b.js".',
  "ops.scene.add.errors.runtime-too-new":
    "manifest.runtime is newer than this editor's runtime, 1.",
  "ops.scene.add.errors.missing-entry": "manifest.entry is not one of files.",
  "ops.scene.add.examples": [
    {
      title: 'A scene from a template, with its own words (topic "howto/templates")',
      params: { id: "opening", template: "title-hero", params: { title: "Why is the sky blue?" } },
    },
    {
      title: "A scene of one file",
      params: {
        id: "lower_third",
        manifest: { name: "Lower third", entry: "index.html", runtime: 1 },
        files: { "index.html": "<!doctype html><h1>Name</h1>" },
      },
    },
    {
      title: "A scene with a parameter that its code reads every frame",
      params: {
        id: "caption_card",
        manifest: {
          name: "Caption card",
          entry: "index.html",
          runtime: 1,
          params: [{ id: "text", name: "Text", type: "text", default: "Hello" }],
        },
        files: {
          "index.html":
            '<!doctype html><p id="line"></p><script type="module" src="main.js"></script>',
          "main.js":
            'const line = document.getElementById("line");\naq.frame((seconds) => {\n  line.textContent = aq.param("text", seconds);\n});\n',
        },
      },
    },
  ],

  "ops.scene.update.summary": "changes the manifest of a scene: name, entry, params",
  "ops.scene.update.description":
    "Changes fields of the manifest of a scene (its scene.json): name, description, entry, runtime, params and tags. The fields in changes take the place of what they were, whole: params with a new param is the full list of params. clear takes the fields it names away. The entry has to be one of the files of the scene. The code of the scene is for aq_file_edit and aq_file_write; aq_object_read gives the manifest as it is.",
  "ops.scene.update.params.changes": "The fields of the SceneManifest to change; the rest stay.",
  "ops.scene.update.errors.not-found": "There is no scene with this id.",
  "ops.scene.update.errors.invalid-value":
    "The manifest with these changes does not fit the project format.",
  "ops.scene.update.errors.runtime-too-new": "runtime is newer than this editor's runtime, 1.",
  "ops.scene.update.errors.missing-entry": "The entry is not one of the files of the scene.",
  "ops.scene.update.examples": [
    {
      title: "A new name for a scene",
      params: { scene: "title", changes: { name: "Opening title" } },
    },
    {
      title: "A new description, and no tags",
      params: {
        scene: "title",
        changes: { description: "A numbered chapter title" },
        clear: ["tags"],
      },
    },
  ],

  "ops.scene.remove.summary":
    "removes a scene and its files, and with withUses the clips that use it",
  "ops.scene.remove.description":
    "Takes a scene out of the project with all the files of its folder. While clips use it, it fails with scene-in-use, unless withUses is true: then those clips go in the same step, with the joins at their edges. dry_run lists everything it would remove.",
  "ops.scene.remove.errors.not-found": "There is no scene with this id.",
  "ops.scene.remove.errors.scene-in-use": "Clips use the scene and withUses is not true.",
  "ops.scene.remove.examples": [
    { title: "A scene and its clips", params: { scene: "title", withUses: true } },
  ],

  "ops.sound.add.summary":
    "creates music or sound effects from a template, or a sound of its own code",
  "ops.sound.add.params.template": 'Ready music, effects: topic "howto/make-sound".',
  "ops.sound.add.params.params": "Its values, by id.",
  "ops.sound.add.description":
    'Creates the folder sounds/<id>/ with the manifest of the sound (sound.json) and its first files, as one step: from a template, music or sound effects that are ready (topic "howto/make-sound"), or from manifest and files of its own. Sound code computes audio once, in a worker without a page, so manifest.entry is a .js or .mjs file, and has to be one of files. manifest.runtime is 1 in this editor. outputs names several sounds that one program makes; a clip picks one with source.output. A file is at most 8 MiB. Clips play it with source {"kind":"sound","sound":"<id>"} on an audio track; clip.add can come in the same batch.',
  "ops.sound.add.fields.template":
    "Id of a template; the sound gets a copy of its files. The result lists its params, its files and how long its clips are best.",
  "ops.sound.add.fields.params":
    "Values of the template, by the id of the param. They become its defaults; a clip sets its own as param.<id>.",
  "ops.sound.add.fields.files":
    'Path in the folder of the sound → text of the file, such as {"sound.js":"…"}. Paths are relative, with / between folders.',
  "ops.sound.add.errors.id-taken": "There is a sound with this id already.",
  "ops.sound.add.errors.invalid-value":
    "The entry is not a .js or .mjs file, or a path of files is no path of a code file in the folder of the sound.",
  "ops.sound.add.errors.not-found":
    "A file would go in the folder of a scene or sound that is not there.",
  "ops.sound.add.errors.file-too-large": "A file is larger than 8 MiB.",
  "ops.sound.add.errors.path-taken":
    'Two of files need the same place: a file where another one needs a folder, as "a" and "a/b.js".',
  "ops.sound.add.errors.runtime-too-new":
    "manifest.runtime is newer than this editor's runtime, 1.",
  "ops.sound.add.errors.missing-entry": "manifest.entry is not one of files.",
  "ops.sound.add.examples": [
    {
      title: "Background music that is ready; its clip says how long it is",
      params: { id: "bgm", template: "music", params: { tempo: 1.2 } },
    },
    {
      title: "A sound of one file, a second of silence",
      params: {
        id: "whoosh",
        manifest: { name: "Whoosh", entry: "sound.js", runtime: 1 },
        files: { "sound.js": "aq.sound(({ frames }) => new Float32Array(frames));\n" },
      },
    },
  ],

  "ops.sound.update.summary": "changes the manifest of a sound: name, entry, params, outputs",
  "ops.sound.update.description":
    "Changes fields of the manifest of a sound (its sound.json): name, description, entry, runtime, params, tags and outputs. The fields in changes take the place of what they were, whole. clear takes the fields it names away. The entry has to be a .js or .mjs file of the sound. aq_object_read gives the manifest as it is.",
  "ops.sound.update.params.changes": "The fields of the SoundManifest to change; the rest stay.",
  "ops.sound.update.errors.not-found": "There is no sound with this id.",
  "ops.sound.update.errors.invalid-value":
    "The manifest with these changes does not fit the project format, or its entry is no .js or .mjs file.",
  "ops.sound.update.errors.runtime-too-new": "runtime is newer than this editor's runtime, 1.",
  "ops.sound.update.errors.missing-entry": "The entry is not one of the files of the sound.",
  "ops.sound.update.examples": [
    { title: "A new name for a sound", params: { sound: "impacts", changes: { name: "Hits" } } },
  ],

  "ops.sound.remove.summary":
    "removes a sound and its files, and with withUses the clips that use it",
  "ops.sound.remove.description":
    "Takes a sound out of the project with all the files of its folder. While clips use it, it fails with sound-in-use, unless withUses is true: then those clips go in the same step, with the joins at their edges.",
  "ops.sound.remove.errors.not-found": "There is no sound with this id.",
  "ops.sound.remove.errors.sound-in-use": "Clips use the sound and withUses is not true.",
  "ops.sound.remove.examples": [
    { title: "A sound and its clips", params: { sound: "impacts", withUses: true } },
  ],

  "ops.source.replace.summary":
    "makes every clip that uses an asset, scene or sound use another one of the same kind",
  "ops.source.replace.description":
    "Every clip of every timeline that uses from uses to instead; everything else about the clips stays as it is. from need not be in the project any more, as when a file took it away; to has to be. An asset takes the place of an asset that clips can show: a video or image clip needs one of its own kind, and an audio clip an audio or video asset.",
  "ops.source.replace.params.kind": '"asset", "scene" or "sound".',
  "ops.source.replace.params.from": "Id of what clips use now.",
  "ops.source.replace.params.to": "Id to use instead, same kind.",
  "ops.source.replace.errors.invalid-value":
    "from and to are the same, or a clip cannot show the asset to (the error names the clip).",
  "ops.source.replace.errors.not-found": "There is no asset, scene or sound to of this kind.",
  "ops.source.replace.errors.not-in-use": "No clip uses from.",
  "ops.source.replace.examples": [
    {
      title: "The English narration in place of the Chinese one",
      params: { kind: "asset", from: "narration-zh", to: "narration-en" },
    },
  ],

  "ops.file.remove.summary": "removes a code file that is no entry",
  "ops.file.remove.description":
    "Takes a code file out of a scene, a sound or code/. The file that starts a scene or a sound (its entry) stays: scene.remove and sound.remove take a whole scene or sound away. Code that imports the file is not changed.",
  "ops.file.remove.errors.not-found": "There is no file at this path.",
  "ops.file.remove.errors.entry-in-use": "The file is the entry of its scene or sound.",
  "ops.file.remove.examples": [{ title: "A shared file", params: { path: "code/animate.js" } }],

  "ops.file.rename.summary": "renames or moves a code file",
  "ops.file.rename.description":
    "Gives a code file another path, within a scene, a sound or code/, or from one of them to another. The entry of a scene or sound can only get another name in its own folder, and the manifest follows it. Code that imports the file by its old path is not changed: aq_search with kind text finds those imports.",
  "ops.file.rename.params.from": "Path now.",
  "ops.file.rename.params.to": "New path.",
  "ops.file.rename.errors.not-found":
    "There is no file at from, or to is in the folder of a scene or sound that is not there.",
  "ops.file.rename.errors.path-taken":
    "There is a file at to already, or to needs a place that a file or folder has.",
  "ops.file.rename.errors.entry-in-use": "from is an entry, and to is outside its folder.",
  "ops.file.rename.errors.file-too-large": "The file is larger than 8 MiB.",
  "ops.file.rename.errors.invalid-value":
    "to is no path of a code file, or the entry of a sound would not be a .js or .mjs file.",
  "ops.file.rename.errors.runtime-too-new":
    "The manifest of the scene or sound that follows the entry names a runtime newer than 1.",
  "ops.file.rename.errors.missing-entry": "The manifest that follows the entry does not find it.",
  "ops.file.rename.examples": [
    {
      title: "A shared file with a new name",
      params: { from: "code/animate.js", to: "code/motion.js" },
    },
  ],

  "ops.timeline.rename.summary": "renames a timeline",
  "ops.timeline.rename.description":
    "Sets the name of a timeline, which people see. Its id, and the folder timelines/<id>/, stay.",
  "ops.timeline.rename.errors.not-found": "There is no timeline with this id.",
  "ops.timeline.rename.examples": [
    { title: "A new name for a timeline", params: { timeline: "main", name: "Main cut" } },
  ],

  "ops.section.add.summary": "adds a section to a timeline, which makes it longer",
  "ops.section.add.description":
    "A timeline is made of sections laid end to end, and its length is the sum of theirs. section.add puts a new one before the section named by before, or last. The last section can have no duration: it, and the timeline, then end where the last clip ends, as in a new timeline. Adding one after it gives it the duration it has at that moment. On a timeline without clips, the first section added takes the place of the nameless one that a new timeline has, so sections with durations can be laid out before there are any clips. Clips keep their start times: they are on the timeline, not in sections. Sections, tracks and clips of one timeline share their ids.",
  "ops.section.add.errors.not-found": "There is no timeline with this id, or no section before.",
  "ops.section.add.errors.id-taken":
    "A section, track or clip of the timeline has this id already.",
  "ops.section.add.errors.invalid-value":
    "A section before another one has no duration, or the last section has a name and no duration, and no clips to give it a length to come after.",
  "ops.section.add.examples": [
    {
      title: "A section at the end",
      params: { timeline: "main", duration: "4", name: "Credits" },
    },
    {
      title: "A section before another one",
      params: { timeline: "main", id: "section_recap", duration: "3", before: "section_end" },
    },
  ],

  "ops.section.update.summary": "changes the duration or name of a section",
  "ops.section.update.description":
    "Changes the duration or the name of a section; clear takes the name away, or the duration of the last section, which then ends where the last clip ends, and the timeline with it. A duration for that section makes the timeline that long, also past the last clip, where it is empty. The timeline gets longer or shorter by as much and the sections after it move; clips keep their start times, so a shorter section can leave clips past the end of the timeline. section.moveBoundary moves a boundary without changing the length.",
  "ops.section.update.params.clear":
    '["name"] takes the name away; ["duration"] takes the duration of the last section away.',
  "ops.section.update.errors.not-found": "There is no timeline or section with this id.",
  "ops.section.update.errors.invalid-value":
    "clear has duration for a section that is not the last one.",
  "ops.section.update.examples": [
    {
      title: "A longer section",
      params: { timeline: "main", section: "section_intro", duration: "6" },
    },
    {
      title: "A section without its name",
      params: { timeline: "main", section: "section_body", clear: ["name"] },
    },
    {
      title: "The timeline ends with its last clip again",
      params: { timeline: "main", section: "section_end", clear: ["duration"] },
    },
  ],

  "ops.section.split.summary": "splits a section in two at a moment; the length stays",
  "ops.section.split.description":
    "Splits the section that at is in: the part before at keeps the section, its id and name; the part after it is a new section right after it, with id and name. at has to be inside a section, not where one starts or ends. The length of the timeline and everything on it stay. Sections, tracks and clips of one timeline share their ids.",
  "ops.section.split.params.at": "Moment of the timeline to split at, seconds.",
  "ops.section.split.errors.not-found": "There is no timeline with this id.",
  "ops.section.split.errors.id-taken":
    "A section, track or clip of the timeline has this id already.",
  "ops.section.split.errors.invalid-value":
    "at is where a section starts or ends, or not before the end of the timeline.",
  "ops.section.split.examples": [
    {
      title: "A new section from 12 seconds on",
      params: { timeline: "main", at: "12", name: "Outro" },
    },
  ],

  "ops.section.moveBoundary.summary": "moves the boundary after a section; the length stays",
  "ops.section.moveBoundary.description":
    "Moves the end of a section, which is the start of the next one, to at: one of the two gets longer and the other shorter by as much. at has to stay inside the two. The length of the timeline, the other boundaries and everything on the timeline stay. The last section has no boundary after it: section.update changes its duration, and with it the length.",
  "ops.section.moveBoundary.params.section":
    "Section id (aq_timeline_read); the boundary is at its end.",
  "ops.section.moveBoundary.params.at": "Where the boundary goes, seconds of the timeline.",
  "ops.section.moveBoundary.errors.not-found": "There is no timeline or section with this id.",
  "ops.section.moveBoundary.errors.invalid-value":
    "at is not inside the section and the next one, or the section is the last one.",
  "ops.section.moveBoundary.examples": [
    {
      title: "The intro ends at 6 seconds",
      params: { timeline: "main", section: "section_intro", at: "6" },
    },
  ],

  "ops.section.remove.summary": "removes a section; its time goes to the one before it",
  "ops.section.remove.description":
    "Takes a section away and adds its duration to the section before it, or to the next one when it is the first. The length of the timeline, the other boundaries and everything on the timeline stay. Where one of the two has no duration, what is left has none either and ends with the last clip. The last section of a timeline stays.",
  "ops.section.remove.errors.not-found": "There is no timeline or section with this id.",
  "ops.section.remove.errors.last-section": "It is the only section of the timeline.",
  "ops.section.remove.examples": [
    { title: "A section", params: { timeline: "main", section: "section_end" } },
  ],

  "ops.track.add.summary": "adds a video, audio or caption track",
  "ops.track.add.description":
    "Adds a track to a timeline: video tracks hold video, image, scene, timeline, color and text clips; audio tracks hold audio, sound and timeline clips; caption tracks hold text clips, and a new one has a look for them that people can read on any picture, above the captions of the tracks that are there. Tracks go from the back of the picture forward: a new one goes right behind the track named by before, or without before in front of all. Sections, tracks and clips of one timeline share their ids.",
  "ops.track.add.params.kind": '"video", "audio" or "caption".',
  "ops.track.add.params.role": "What it is for, on audio tracks: a label.",
  "ops.track.add.params.before":
    "Id of the track it goes right behind (tracks go from the back of the picture forward); without it, in front of all.",
  "ops.track.add.errors.not-found": "There is no timeline with this id, or no track before.",
  "ops.track.add.errors.id-taken": "A section, track or clip of the timeline has this id already.",
  "ops.track.add.errors.invalid-value": "role is for audio tracks only.",
  "ops.track.add.examples": [
    {
      title: "A video track in front of the others",
      params: { timeline: "main", kind: "video", name: "Titles" },
    },
    {
      title: "An audio track for sound effects, right behind the music track",
      params: {
        timeline: "main",
        id: "track_sfx",
        kind: "audio",
        name: "Effects",
        role: "effects",
        before: "track_music",
      },
    },
  ],

  "ops.track.update.summary":
    "changes the name, hidden, muted, solo, locked or role of a track, or how its captions come and go",
  "ops.track.update.description":
    "Changes settings of a track. hidden is for video and caption tracks; muted, solo and role are for audio tracks; enter and exit are for caption tracks: a setting that a kind of track does not have fails with invalid-value. locked only keeps people from changing its clips in the editor: AI changes them all the same.",
  "ops.track.update.fields.changes.locked":
    "true keeps people from dragging, trimming or deleting its clips in the editor; aq_edit changes them all the same.",
  "ops.track.update.fields.changes.hidden":
    "true leaves the track out of the picture; video and caption tracks.",
  "ops.track.update.fields.changes.muted": "true silences the track; audio tracks.",
  "ops.track.update.fields.changes.solo":
    "true plays only the tracks that are solo, while any is; audio tracks.",
  "ops.track.update.fields.changes.role":
    'What the track is for, a label: "voice", "music" or "effects"; audio tracks.',
  "ops.track.update.fields.changes.enter":
    'How each caption of the track comes in, a Transition such as {"type":"text-fade","duration":"0.3"}, unless the caption has its own; null for not at all.',
  "ops.track.update.fields.changes.exit": "The same for how each caption goes out.",
  "ops.track.update.errors.not-found": "There is no timeline or track with this id.",
  "ops.track.update.errors.transition-missing": "There is no such transition.",
  "ops.track.update.errors.transition-unsupported":
    "This editor cannot do this transition on captions yet.",
  "ops.track.update.errors.invalid-value":
    "The kind of track does not have one of these settings, or a value of the transition does not fit.",
  "ops.track.update.examples": [
    {
      title: "A muted track",
      params: { timeline: "main", track: "track_music", changes: { muted: true } },
    },
  ],

  "ops.track.move.summary": "moves a track behind another one, or in front of all",
  "ops.track.move.description":
    "Changes the order of the tracks, which go from the back of the picture forward: the track goes right behind the track named by before (that one covers it), or without before in front of all, where it covers the others. Its clips go with it. The result says where it is now: behind which track, or in front of all.",
  "ops.track.move.params.before":
    "Id of the track it goes right behind (tracks go from the back of the picture forward); without it, in front of all.",
  "ops.track.move.errors.not-found":
    "There is no timeline or track with this id, or no track before.",
  "ops.track.move.examples": [
    {
      title: "A track on top of all the others, as for captions over everything",
      params: { timeline: "main", track: "track_overlay" },
    },
    {
      title: "A track right behind another one, which covers it",
      params: { timeline: "main", track: "track_overlay", before: "track_video" },
    },
  ],

  "ops.track.remove.summary": "removes a track with all its clips",
  "ops.track.remove.description":
    "Takes a track away with all its clips and their joins, as one step. dry_run lists everything it would remove.",
  "ops.track.remove.errors.not-found": "There is no timeline or track with this id.",
  "ops.track.remove.examples": [
    { title: "A track and its clips", params: { timeline: "main", track: "track_overlay" } },
  ],

  "ops.clip.add.summary": "puts a clip on a track: an asset, a scene, a sound, a color or a text",
  "ops.clip.add.description":
    'Puts a new clip on a track, from start (on the timeline) for duration. source says what it shows or plays, and the kind of the track has to hold it (topic "types/ClipSource"). A scene, sound or asset that is not in the project fails with not-found (only the user adds assets). A clip past the end of the timeline makes it longer. Clips already in the way make it fail with overlap, unless overlap is "overwrite": then the parts in the way are cut away; or "insert": then room is made first as timeline.openGap does at start for duration, on rippleTracks and its own track (the result lists what moved and what was cut in two). properties sets values and keyframes from the start (paths: topic "howto/keyframes"); enter and exit are transitions at its edges; effects are the effects on its picture, whose parameters go in properties as effect.<effect id>.<parameter>. Sections, tracks and clips of one timeline share their ids; with id, later operations of the batch can name the clip.',
  "ops.clip.add.params.enter": "Transition at its start.",
  "ops.clip.add.params.exit": "Transition at its end.",
  "ops.clip.add.fields.properties":
    'Property path → a value or keyframes, such as {"opacity":0.8,"param.title":"Hello"}; keyframe times are on the clip\'s clock (topic "howto/times").',
  "ops.clip.add.fields.effects.id": "Id of the effect, unique on this clip.",
  "ops.clip.add.fields.effects.type": 'Kind of effect, such as "blur" or "crop".',
  "ops.clip.add.fields.effects.start":
    "When it starts to work, seconds from the start of the clip; without it, the start of the clip.",
  "ops.clip.add.fields.effects.end":
    "When it stops working, seconds from the start of the clip; without it, the end of the clip.",
  "ops.clip.add.errors.not-found":
    "There is no timeline or track with this id, or the scene, sound or asset of source is not there (the error names similar ones).",
  "ops.clip.add.errors.wrong-track": "The kind of the track cannot hold this kind of clip.",
  "ops.clip.add.errors.id-taken": "A section, track or clip of the timeline has this id already.",
  "ops.clip.add.errors.not-animatable":
    "A property in properties that cannot have keyframes has them, such as fit.",
  "ops.clip.add.errors.invalid-value":
    "Its time (speed) is given for a source that has none, such as a color or a caption.",
  "ops.clip.add.errors.source-start": "With its time, the clip would begin before its media does.",
  "ops.clip.add.errors.source-end":
    "With its time, the clip would go on after its media ends: shorter, or slower.",
  "ops.clip.add.errors.overlap":
    'Clips on the track are in the way and overlap is "reject" (the error names them).',
  "ops.clip.add.errors.not-moved":
    "Only for what people do in the editor; aq_edit does not give it.",
  "ops.clip.add.examples": [
    {
      title: "A color clip",
      params: {
        timeline: "main",
        track: "track_overlay",
        start: "0",
        duration: "3",
        source: { kind: "color", color: "#3366ff" },
      },
    },
    {
      title: "A clip of a scene with an id, a parameter and a fade in",
      params: {
        timeline: "main",
        track: "track_video",
        id: "clip_title2",
        start: "31",
        duration: "4",
        source: { kind: "scene", scene: "title" },
        properties: { "param.title": "Chapter 2" },
        enter: { type: "fade", duration: "0.5" },
      },
    },
    {
      title: "A color clip put in at 10 seconds, everything after it 2 seconds later",
      params: {
        timeline: "main",
        track: "track_video",
        start: "10",
        duration: "2",
        source: { kind: "color", color: "#000000" },
        overlap: "insert",
      },
    },
  ],

  "ops.clip.remove.summary": "removes clips; with ripple, what follows moves back into their place",
  "ops.clip.remove.description":
    "Takes clips away, as one step, with the joins at their edges. Without ripple nothing else moves. With ripple: true the time they took is taken out as timeline.closeGap does, on rippleTracks or all tracks; another clip in that time on those tracks, such as the sound of a picture removed alone, makes it fail with ripple-blocked. Captions are no reason for that: they lose the time that they have there, and one that was all in it goes (captionsRemoved lists it).",
  "ops.clip.remove.params.ripple":
    "true takes the time of the clips out, so that what follows moves back into it.",
  "ops.clip.remove.errors.not-found":
    "There is no timeline with this id, or one of the clips or rippleTracks is not on it.",
  "ops.clip.remove.errors.ripple-blocked":
    "With ripple, other clips on the tracks that move are in the time that the clips took.",
  "ops.clip.remove.examples": [
    { title: "A clip", params: { timeline: "main", clips: ["clip_idea"] } },
    {
      title: "A clip, and what follows on its track moves back into its place",
      params: {
        timeline: "main",
        clips: ["clip_lottie"],
        ripple: true,
        rippleTracks: ["track_overlay"],
      },
    },
  ],

  "ops.timeline.closeGap.summary":
    "takes empty stretches out of a timeline; what follows moves back",
  "ops.timeline.closeGap.description":
    "Takes stretches of time out of the timeline: on rippleTracks (all tracks without it), every clip from the end of a stretch on moves back by its length and those of the stretches before it. Sections and markers move back too: a section all inside a stretch goes (the result lists it), markers inside go to its start. The timeline gets shorter by as much, unless clips on other tracks reach further. On the tracks that move, the stretches have to be empty, or it fails with ripple-blocked and writes nothing; captions can be in them, and go along with time: across an edge of a stretch they get shorter by what is in it, all inside they go (captionsRemoved lists them). Overlapping stretches count once.",
  "ops.timeline.closeGap.params.ranges":
    'Each {"from","to"}: seconds of the timeline, from before to; at least one.',
  "ops.timeline.closeGap.errors.not-found":
    "There is no timeline with this id, or one of rippleTracks is not on it.",
  "ops.timeline.closeGap.errors.invalid-value":
    "A stretch does not start before it ends, or ends past the end of the timeline.",
  "ops.timeline.closeGap.errors.ripple-blocked":
    "Clips on the tracks that move are in one of the stretches.",
  "ops.timeline.closeGap.examples": [
    {
      title: "The empty start of one track",
      params: {
        timeline: "main",
        ranges: [{ from: "0", to: "6" }],
        rippleTracks: ["track_overlay"],
      },
    },
  ],

  "ops.timeline.openGap.summary": "puts empty time into a timeline; what follows moves on",
  "ops.timeline.openGap.description":
    "Puts duration seconds of empty time into the timeline at at: on rippleTracks (all tracks without it), every clip from at on moves on by duration, and a clip across at is cut there, its part after the cut moving on with them (split lists both ids; linked parts after the cut get a new link); a caption across at is not cut, and stays whole on the side where more of it is. The section that at is in gets longer, on a boundary the one after it, and markers from at on move on; but sections and markers stay when a track that does not move has something after at. The timeline ends no earlier than its last clip. For several clips that go in at once, as with pasting, followed by clip.add.",
  "ops.timeline.openGap.params.at": "Moment of the timeline, seconds; at its end at the latest.",
  "ops.timeline.openGap.params.duration": "How much time to put in, seconds, more than 0.",
  "ops.timeline.openGap.errors.not-found":
    "There is no timeline with this id, or one of rippleTracks is not on it.",
  "ops.timeline.openGap.errors.invalid-value": "at is past the end of the timeline.",
  "ops.timeline.openGap.examples": [
    {
      title: "Two empty seconds at 10 seconds, on every track",
      params: { timeline: "main", at: "10", duration: "2" },
    },
  ],

  "ops.timeline.removeRange.summary":
    "takes away what is on tracks between two moments; with ripple, closes that time too",
  "ops.timeline.removeRange.description":
    "Takes away what is on tracks from from to to, as lift and extract do between in and out: clips inside go, clips across from or to lose the part inside, and a clip across both becomes two, the part after to a new clip (split lists both ids; linked parts after the cut get a new link); a caption across both is not cut, and stays whole on the side where more of it is, or with ripple loses just that time. Without ripple the time stays, empty; with ripple: true it is taken out on the same tracks, as timeline.closeGap does.",
  "ops.timeline.removeRange.params.from": "Start of the stretch, seconds of the timeline.",
  "ops.timeline.removeRange.params.to": "End of the stretch, after from, at the end at the latest.",
  "ops.timeline.removeRange.params.tracks": "Track ids (aq_timeline_read); without, all tracks.",
  "ops.timeline.removeRange.params.ripple":
    "true takes the time out as well, so that what follows moves back.",
  "ops.timeline.removeRange.errors.not-found":
    "There is no timeline with this id, or one of tracks is not on it.",
  "ops.timeline.removeRange.errors.invalid-value":
    "from is not before to, or to is past the end of the timeline.",
  "ops.timeline.removeRange.examples": [
    {
      title: "Lift: 10 to 12 seconds, left empty",
      params: { timeline: "main", from: "10", to: "12" },
    },
    {
      title: "Extract: 10 to 12 seconds, and what follows moves back",
      params: { timeline: "main", from: "10", to: "12", ripple: true },
    },
  ],

  "ops.clip.update.summary":
    "changes the name, source, offset, loop, hidden, draft or link of a clip",
  "ops.clip.update.description":
    "Changes fields of a clip itself. What it shows (source) can change, as long as its track holds the new kind. Where the clip is and how long are for clip.move and clip.trim; its transitions for clip.setTransition; its properties and keyframes for property.edit; its effects for the effect operations. clear takes the fields it names away.",
  "ops.clip.update.fields.changes.source":
    "What it shows or plays now; its track has to hold the kind.",
  "ops.clip.update.fields.changes.offset":
    "Reading of the clip's clock at its first frame, seconds; keyframes are on that clock, so they stay with the picture.",
  "ops.clip.update.fields.changes.loop":
    'true plays the media again from its start when it ends (a video, sound or scene with a known length; topic "howto/loop").',
  "ops.clip.update.fields.changes.hidden": "true leaves the clip out of the picture and the sound.",
  "ops.clip.update.fields.changes.draft": "true marks it a sketch to look at an idea.",
  "ops.clip.update.fields.changes.link":
    "Clips with the same link move together when people drag them, like the picture and sound of a video; clip.move moves only the clips it lists.",
  "ops.clip.update.errors.not-found":
    "There is no timeline or clip with this id, or the scene, sound or asset of the new source is not there.",
  "ops.clip.update.errors.invalid-value":
    "The clip with these changes does not fit the project format.",
  "ops.clip.update.errors.wrong-track":
    "The track of the clip cannot hold the kind of the new source.",
  "ops.clip.update.errors.overlap": "The clip would overlap other clips on its track.",
  "ops.clip.update.examples": [
    {
      title: "A new name for a clip",
      params: { timeline: "main", clip: "clip_title", changes: { name: "Opening" } },
    },
    {
      title: "Another asset for a clip, and no draft mark",
      params: {
        timeline: "main",
        clip: "clip_idea",
        changes: { source: { kind: "image", media: { asset: "logo" } } },
        clear: ["draft"],
      },
    },
  ],

  "ops.clip.setTransition.summary":
    "puts a transition at the start (enter) or end (exit) of a clip, or takes it away with null",
  "ops.clip.setTransition.description":
    'Sets the transition at the beginning of a clip (enter: from nothing to the clip) or at its end (exit: from the clip to nothing), such as a fade in or out; null takes one away, and an edge left out stays as it is. Built-in transitions for pictures are fade, dip, blur, slide, pop, push, wipe, shape, blinds, pixelate and glitch; for sound fade and fade-linear; texts have more, such as typewriter and text-rise (topic "types/Transition"; which suits what: "howto/choose-transition"). Without curve a new one goes the way it does by itself (pop settles, slide slows down), and the same one keeps its curve; [0,0,1,1] is an even speed. enter and exit together fit in the clip. A transition between two clips that touch is a join: join.add.',
  "ops.clip.setTransition.errors.not-found": "There is no timeline or clip with this id.",
  "ops.clip.setTransition.errors.transition-missing":
    "There is no such transition, or it does not work on this kind of clip (wipe on sound, typewriter on a video).",
  "ops.clip.setTransition.errors.transition-unsupported":
    "This editor cannot do this transition at this edge yet.",
  "ops.clip.setTransition.errors.invalid-value":
    "values has a property the transition does not have, or a value out of its range.",
  "ops.clip.setTransition.errors.transition-too-long":
    "The enter and exit transitions together, or a transition and the join at the other edge, would be longer than the clip.",
  "ops.clip.setTransition.examples": [
    {
      title: "A fade out",
      params: { timeline: "main", clip: "clip_interview", exit: { type: "fade", duration: "0.5" } },
    },
    {
      title: "A wipe in to the left, and no fade out",
      params: {
        timeline: "main",
        clip: "clip_card",
        enter: { type: "wipe", duration: "0.6", values: { direction: "left" } },
        exit: null,
      },
    },
  ],

  "ops.join.add.summary": "puts a transition on the cut between two clips that touch",
  "ops.join.add.description":
    'Puts a join, a transition from one clip to the next, on the cut between two clips on one video or audio track, where from ends exactly where to starts. A cut has one join at most. The transition is named by type (built in: fade, dip, blur, push, cover, zoom, spin, whip, wipe, shape, blinds, pixelate, glitch, leak for pictures; fade, fade-linear for sound), as in topic "types/Transition"; most cuts need none, see "howto/choose-transition". Without duration it takes the default length of the transition (0.5 to 0.9 s for pictures, 0.2 s for sound), or as much as fits. align says where it is around the cut: "center" half before and half after, "before" it ends at the cut, "after" it starts at it; without align the editor picks by how much the two clips have past the cut. Without curve it goes the way it does by itself; [0,0,1,1] is an even speed. The join moves with the clips while they stay together; moving one of them apart removes it.',
  "ops.join.add.params.from": "Clip id before the cut.",
  "ops.join.add.params.to": "Clip id after the cut, starting where the first ends.",
  "ops.join.add.params.duration":
    "Length, seconds; without it, the transition's default (0.5 to 0.9 for pictures, 0.2 for sound), or less where less fits.",
  "ops.join.add.fields.type":
    "Built in: fade, dip, blur, push, cover, zoom, spin, whip, wipe, shape, blinds, pixelate, glitch or leak for pictures, fade or fade-linear for sound.",
  "ops.join.add.errors.not-found":
    "There is no timeline with this id, or one of the clips is not on it.",
  "ops.join.add.errors.invalid-value":
    "from and to are the same clip, or values does not fit the transition.",
  "ops.join.add.errors.not-adjacent":
    "The clips are on different tracks, or there is a gap between them.",
  "ops.join.add.errors.join-taken":
    "The cut has a join already (the error names it): join.update changes it.",
  "ops.join.add.errors.id-taken": "There is a join with this id already.",
  "ops.join.add.errors.transition-too-long":
    "There is no room for a join at this cut, or duration is longer than what fits (the error gives the longest).",
  "ops.join.add.errors.wrong-track": "The clips are on a caption track, which has no joins.",
  "ops.join.add.errors.transition-missing":
    "There is no such transition, or it does not work on the media of this track.",
  "ops.join.add.errors.transition-unsupported":
    "This editor cannot do this transition as a join yet.",
  "ops.join.add.examples": [
    {
      title: "A cross-fade between two clips",
      params: { timeline: "main", from: "clip_interview", to: "clip_logo", type: "fade" },
    },
    {
      title: "A push to the left that ends at the cut",
      params: {
        timeline: "main",
        from: "clip_interview",
        to: "clip_logo",
        type: "push",
        duration: "0.4",
        align: "before",
        values: { direction: "left" },
      },
    },
  ],

  "ops.effect.add.summary":
    "puts an effect on a clip, an audio track or the master, with the values of its parameters",
  "ops.effect.add.description":
    'Puts an effect on one of: a clip (clip), an audio track (track) or the master of the timeline (master: true). Clips on video tracks take effects of pictures: brightness, contrast, saturation, temperature, hue, tones, lut, blur, motion-blur, sharpen, crop, round, outline, shadow, reflection, flip, glow, vignette, grain, aberration, pixelate, mosaic, chroma-key (topic "howto/effects"). Clips on audio tracks, audio tracks and the master take effects of sound: eq, compressor, limiter, reverb (topic "howto/mixing"). Effects work in the order of their list, each on what the one before made; index puts it at a place of the list, and without index it goes last. The parameters of the effect are properties of what it is on, effect.<effect id>.<parameter>: values sets them here, plain or with keyframes, and property.edit changes them later (owner clip, track or master). A parameter left out has a default that changes nothing. start and end, in seconds from the start of the clip, limit when an effect of a clip works; tracks and the master have none.',
  "ops.effect.add.params.start": "Seconds from the clip's start; only for a clip.",
  "ops.effect.add.params.end": "Seconds from the clip's start; only for a clip.",
  "ops.effect.add.fields.type":
    "Pictures: brightness, contrast, saturation, temperature, hue, tones, lut, blur, motion-blur, sharpen, crop, round, outline, shadow, reflection, flip, glow, vignette, grain, aberration, pixelate, mosaic or chroma-key. Sound: eq, compressor, limiter or reverb.",
  "ops.effect.add.fields.values":
    'Parameter → a value or keyframes, such as {"radius":8} for blur or {"mid2.gain":-6} for eq; the effect\'s own parameter names, without effect.<id>.',
  "ops.effect.add.errors.not-found":
    "There is no timeline, clip or track with this id, no effect of this type, or no parameter of this name in values (the error names it).",
  "ops.effect.add.errors.wrong-track":
    "The effect is not for the clip: effects of sound go on clips on audio tracks, effects of pictures on clips on video tracks; or the track is not an audio track.",
  "ops.effect.add.errors.wrong-target":
    "An effect of pictures on an audio track or the master, which take effects of sound only.",
  "ops.effect.add.errors.not-applicable":
    "start or end on an effect of a track or the master, which works all along.",
  "ops.effect.add.errors.invalid-value":
    "A value does not fit its parameter, or start and end are not within the clip with start before end.",
  "ops.effect.add.errors.id-taken": "The clip has an effect with this id already.",
  "ops.effect.add.errors.not-animatable":
    "A parameter that cannot have keyframes has them, such as the edge of blur.",
  "ops.effect.add.examples": [
    {
      title: "A blur",
      params: { timeline: "main", clip: "clip_title", type: "blur", values: { radius: 8 } },
    },
    {
      title: "An equalizer on an audio track that takes 6 dB off around 300 Hz",
      params: {
        timeline: "main",
        track: "track_music",
        type: "eq",
        values: { "mid1.freq": 300, "mid1.gain": -6, "mid1.q": 1.4 },
      },
    },
    {
      title: "A compressor on the master",
      params: {
        timeline: "main",
        master: true,
        type: "compressor",
        values: { threshold: -18, ratio: 3, attack: 10, release: 150 },
      },
    },
    {
      title: "A blur that grows over the first second, first in the list",
      params: {
        timeline: "main",
        clip: "clip_logo",
        id: "fx_soft",
        type: "blur",
        index: 0,
        values: {
          radius: {
            keys: [
              { time: "0", value: 0 },
              { time: "1", value: 12 },
            ],
          },
        },
      },
    },
  ],

  "ops.effect.remove.summary": "takes effects off a clip, an audio track or the master",
  "ops.effect.remove.description":
    "Takes effects off a clip, an audio track (track) or the master (master: true) with their parameters (the properties effect.<effect id>.*).",
  "ops.effect.remove.params.effects": "Effect ids of the clip, track or master.",
  "ops.effect.remove.errors.not-found":
    "There is no timeline, clip or track with this id, or it has no effect with one of these ids.",
  "ops.effect.remove.errors.wrong-track": "The track is not an audio track: it has no effects.",
  "ops.effect.remove.examples": [
    {
      title: "An effect",
      params: { timeline: "main", clip: "clip_interview", effects: ["fx_blur"] },
    },
  ],

  "ops.effect.move.summary":
    "moves an effect in the list of its clip, track or master, which changes what it works on",
  "ops.effect.move.description":
    "Moves an effect to another place in the list of its clip, audio track (track) or the master (master: true). Effects work in the order of the list, each on what the one before made, so the order changes the result. index counts from 0 in the list without the effect.",
  "ops.effect.move.errors.not-found":
    "There is no timeline, clip or track with this id, or it has no such effect.",
  "ops.effect.move.errors.wrong-track": "The track is not an audio track: it has no effects.",
  "ops.effect.move.examples": [
    {
      title: "An effect first in the list",
      params: { timeline: "main", clip: "clip_interview", effect: "fx_grade", index: 0 },
    },
  ],

  "ops.effect.update.summary": "turns an effect on or off, or changes when it works",
  "ops.effect.update.description":
    "Turns an effect of a clip, an audio track (track) or the master (master: true) on or off, or changes when an effect of a clip works. Off, it does nothing and keeps its place and parameters. start and end are seconds from the start of the clip, within it; null takes one away, which is the start or the end of the clip. What is left out stays as it is. Its parameters are properties: property.edit changes them.",
  "ops.effect.update.params.start": "Seconds from the clip's start; null for its start.",
  "ops.effect.update.params.end": "Seconds from the clip's start; null for its end.",
  "ops.effect.update.errors.not-found":
    "There is no timeline, clip or track with this id, or it has no such effect.",
  "ops.effect.update.errors.wrong-track": "The track is not an audio track: it has no effects.",
  "ops.effect.update.errors.not-applicable":
    "start or end for an effect of a track or the master, which works all along.",
  "ops.effect.update.errors.invalid-value":
    "start and end are not within the clip, with start before end.",
  "ops.effect.update.examples": [
    {
      title: "An effect turned off",
      params: { timeline: "main", clip: "clip_interview", effect: "fx_blur", enabled: false },
    },
    {
      title: "An effect from 2 seconds into its clip to its end",
      params: {
        timeline: "main",
        clip: "clip_interview",
        effect: "fx_blur",
        start: "2",
        end: null,
      },
    },
  ],

  "ops.join.update.summary": "changes the type, duration, align, curve or values of a join",
  "ops.join.update.description":
    "Changes a join. A new type names another transition and takes the place of what it was, with its values and curve: without them it starts with its own defaults. values is all of them at once: what it leaves out is the default. null takes curve, align or values away. A longer join has to fit the clips at the cut.",
  "ops.join.update.fields.changes.type": 'Another built-in transition, such as "dip" or "wipe".',
  "ops.join.update.fields.changes.duration": "Length, seconds.",
  "ops.join.update.fields.changes.curve":
    "Speed curve [x1, y1, x2, y2] as in CSS cubic-bezier(); null for an even speed.",
  "ops.join.update.fields.changes.values":
    'Values of the transition\'s own properties, such as {"direction":"left"}; null for the defaults.',
  "ops.join.update.fields.changes.align": '"center", "before" or "after" the cut; null for center.',
  "ops.join.update.errors.not-found": "There is no timeline or join with this id.",
  "ops.join.update.errors.invalid-value":
    "The join with these changes does not fit the project format, values do not fit the transition, or only part of the join is left (join.remove takes it away).",
  "ops.join.update.errors.transition-missing":
    "There is no such transition, or it does not work on the media of this track.",
  "ops.join.update.errors.transition-unsupported":
    "This editor cannot do this transition as a join yet.",
  "ops.join.update.errors.wrong-track": "The track of the join is a caption track.",
  "ops.join.update.errors.transition-too-long":
    "The join would be longer than what fits at the cut (the error gives the longest).",
  "ops.join.update.examples": [
    {
      title: "A longer join",
      params: { timeline: "main", join: "join_1", changes: { duration: "1.5" } },
    },
    {
      title: "A dip to white in place of a fade",
      params: {
        timeline: "main",
        join: "join_1",
        changes: { type: "dip", values: { color: "#ffffff" } },
      },
    },
  ],

  "ops.join.remove.summary": "removes joins",
  "ops.join.remove.description":
    "Takes joins away; the clips meet at a plain cut. It works for any join, also one that only part of is left.",
  "ops.join.remove.errors.not-found": "There is no timeline or join with this id.",
  "ops.join.remove.examples": [
    { title: "A join", params: { timeline: "main", joins: ["join_1"] } },
  ],

  "ops.clip.move.summary": "moves clips to other starts or tracks, in one step",
  "ops.clip.move.description":
    'Moves clips to new start times on the timeline, to other tracks of the same timeline, or both, as one step: a place one clip leaves is free for another of the same batch. What a clip shows moves with it, and so do its keyframes, effects and transitions. A text that leaves a track of captions for one of video keeps how it looks, written on the clip. Each clip appears once. Clips in the way make it fail with overlap, unless overlap is "overwrite": then the parts in the way are cut away. A clip past the end of the timeline makes it longer. Joins go along while their two clips stay together; a join whose clips come apart is removed, and the result lists it under changed. With overlap "insert", room is made first as timeline.openGap does, from the earliest start the clips land at to the latest end, on rippleTracks and the tracks they land on; the clips themselves take no part in that, and where they were stays empty.',
  "ops.clip.move.params.clips": 'Each {"clip":id,"start"?,"track"?}.',
  "ops.clip.move.fields.clips.start":
    'New start on the timeline, seconds as a string: "12.5"; without it, the start stays.',
  "ops.clip.move.fields.clips.track":
    "Track id to move to, which holds the clip's kind; without it, the track stays.",
  "ops.clip.move.errors.not-found": "There is no timeline, clip or track with this id.",
  "ops.clip.move.errors.invalid-value": "The same clip is in clips twice.",
  "ops.clip.move.errors.wrong-track": "The new track cannot hold the kind of the clip.",
  "ops.clip.move.errors.overlap":
    'Moved clips would land on each other, or clips that stay are in the way and overlap is "reject".',
  "ops.clip.move.examples": [
    {
      title: "A clip 1 second later",
      params: { timeline: "main", clips: [{ clip: "clip_idea", start: "11" }] },
    },
    {
      title: "Two clips at once, one to another track",
      params: {
        timeline: "main",
        clips: [
          { clip: "clip_lottie", start: "7" },
          { clip: "clip_idea", start: "12", track: "track_video" },
        ],
        overlap: "overwrite",
      },
    },
    {
      title: "A clip put in at 2 seconds, what follows there moving on",
      params: {
        timeline: "main",
        clips: [{ clip: "clip_idea", start: "2" }],
        overlap: "insert",
      },
    },
  ],

  "ops.clip.trim.summary":
    "moves the start or end of a clip; what it shows stays in place; with ripple, what follows moves along",
  "ops.clip.trim.description":
    "Moves the edges of a clip, as dragging them does: start and end are new times of its edges on the timeline, and what the clip shows stays where it is on the timeline (its offset follows the start). Keyframes stay with the picture; transitions at the edges get shorter when they no longer fit. A clip cannot start before its media starts, or end after its media ends unless it loops. A longer clip that runs into other clips fails with overlap. A join at an edge that moves is removed, and the result lists it under changed. clip.move moves a whole clip. together lists clips trimmed with it: the same edges by the same amount, such as the sound linked to a picture, also where it is longer or shorter, so that they stay in step; list the linked clips there. With ripple: true, what follows the clip's edge moves along by as much as it gets longer or shorter, on rippleTracks and the tracks of the clips: time that goes is taken out as timeline.closeGap does, and fails with ripple-blocked when other clips are in it; time that comes in is put in as timeline.openGap does. The clips of together are neither cut nor pushed; a clip linked to them across the edge that is not in together, or a clip in the way of one of them growing, makes it fail with ripple-blocked. At the start, the clips stay where they start: what they show and everything after them moves instead. A join at an edge that moves stays then, shorter if it has to be.",
  "ops.clip.trim.params.start": "New start; what it shows stays put.",
  "ops.clip.trim.params.end": "New end.",
  "ops.clip.trim.params.together":
    "Clip ids trimmed along, the same edges by the same amount, each once; the linked clips.",
  "ops.clip.trim.params.ripple":
    "true moves what follows along by as much as the clips get longer or shorter.",
  "ops.clip.trim.errors.not-found":
    "There is no timeline or clip with this id, or one of rippleTracks is not on it.",
  "ops.clip.trim.errors.invalid-value":
    "The end of the clip or of one in together would not be after its start.",
  "ops.clip.trim.errors.source-end":
    "The clip would go on after its media ends; only a clip with loop: true goes on past it.",
  "ops.clip.trim.errors.source-start":
    "The clip would start before its media starts; colors, still images and texts have no such limit.",
  "ops.clip.trim.errors.overlap":
    "The clip would run into other clips on its track (the error names them).",
  "ops.clip.trim.errors.ripple-blocked":
    "With ripple, other clips on the tracks that move are in the time that goes, a clip linked to them across the edge is not in together, or a clip is in the way of one growing.",
  "ops.clip.trim.examples": [
    {
      title: "A clip that ends earlier",
      params: { timeline: "main", clip: "clip_interview", end: "15" },
    },
    {
      title: "A clip that starts later",
      params: { timeline: "main", clip: "clip_interview", start: "6" },
    },
    {
      title: "A clip that ends earlier, and what follows on its track moves back into the time",
      params: {
        timeline: "main",
        clip: "clip_interview",
        end: "16",
        ripple: true,
        rippleTracks: ["track_video"],
      },
    },
  ],

  "ops.clip.setSpeed.summary":
    "makes clips faster, slower or backwards; ripple takes what goes with them along",
  "ops.clip.setSpeed.description":
    'Changes how fast clips of video, audio, moving images, scenes and sounds play: speed is how many times as fast as the media (2 is twice as fast, 0.5 half, 1 its own speed again), or duration is how long the clips take then; one of the two. reverse plays them backwards, picture and sound, alone or with a speed. A clip starts where it did and shows the same stretch of its media, so its length changes, to a whole frame. Keyframes, and the times of its effects, go along with what it shows. Clips change only when listed: list the picture and the sound of a video together. With ripple: true everything that is not on a locked track goes along: what is over the clips, such as captions with their words and pictures, stays with what the clips show there, and what comes after moves as much as they got shorter or longer; clips that run under it, such as music and backgrounds, are not cut. rippleTracks lists the tracks that go along instead. Without ripple nothing else changes, and clips that get longer fail with overlap where others are in the way. The result gives each clip with its new times, map (seconds of the media of the first clip against seconds of the timeline), moved, resized, and short: clips whose media ends before what they should cover, with the seconds missing. Topic "howto/speed" has more.',
  "ops.clip.setSpeed.params.clips": "Clip ids, each once; the linked clips too.",
  "ops.clip.setSpeed.params.speed": "Times as fast as the media, 0.1 to 100; or duration.",
  "ops.clip.setSpeed.params.duration":
    "Seconds the clips take then; several have to be equally long.",
  "ops.clip.setSpeed.params.reverse": "true: backwards, false: forwards.",
  "ops.clip.setSpeed.params.keys":
    '"keep": keyframes of transform, opacity, effects and volume keep their pace; default "scale".',
  "ops.clip.setSpeed.params.ripple": "true takes captions, pictures and what follows along.",
  "ops.clip.setSpeed.errors.not-found":
    "There is no timeline or clip with this id, or one of rippleTracks is not on it.",
  "ops.clip.setSpeed.errors.invalid-value":
    "Both speed and duration, or neither without reverse, a speed outside 0.1 to 100, duration with clips that are not as long as each other, or a clip that has no speed (colors, still images, captions).",
  "ops.clip.setSpeed.errors.overlap":
    "A clip that gets longer would run into others on its track: ripple: true moves them along.",
  "ops.clip.setSpeed.errors.would-vanish":
    "A clip that goes along would be shorter than a frame (the error names it): remove it first, or leave its track out with rippleTracks.",
  "ops.clip.setSpeed.examples": [
    {
      title: "A narration a quarter faster, with captions, pictures and what follows",
      params: { timeline: "main", clips: ["clip_voice"], speed: 1.25, ripple: true },
    },
    {
      title: "A video in exactly 6 seconds",
      params: { timeline: "main", clips: ["clip_interview"], duration: "6", ripple: true },
    },
    {
      title: "A video backwards",
      params: { timeline: "main", clips: ["clip_interview"], speed: 1, reverse: true },
    },
  ],

  "ops.clip.freeze.summary": "has a clip stand still for a while, or up to its end",
  "ops.clip.freeze.description":
    "Holds the frame that a clip shows at at, a moment of the timeline within it. mode insert (the default) cuts the clip there and puts a still in between, duration seconds long; the clip goes on after it. The still is a clip of its own, with every property as it is at that moment. together lists clips that wait too, such as its sound: they are cut at the same moment, with silence in between. What comes later moves back to make room; captions and pictures that go on over that moment last longer, and music and sounds that are not in together play on. mode rest turns the rest of the clip into the still and changes nothing else. The result gives the id of the still, after (the clip that goes on), moved, resized and short, as clip.setSpeed does.",
  "ops.clip.freeze.params.mode":
    "insert (the default): it goes on after the still; rest: it does not.",
  "ops.clip.freeze.params.duration": "Seconds, 3 by default; for insert.",
  "ops.clip.freeze.params.together": "Clip ids that wait too, such as its sound.",
  "ops.clip.freeze.params.ripple": "false moves nothing else: the track needs room.",
  "ops.clip.freeze.params.id": "The id of the still.",
  "ops.clip.freeze.errors.not-found":
    "There is no timeline or clip with this id, or one of rippleTracks is not on it.",
  "ops.clip.freeze.errors.invalid-value":
    "at is not within the clip, or the clip has nothing that could stand still (sounds, colors, still images, captions).",
  "ops.clip.freeze.errors.id-taken": "The timeline has something with this id already.",
  "ops.clip.freeze.errors.overlap": "There is no room for the still: ripple: true makes some.",
  "ops.clip.freeze.examples": [
    {
      title: "The picture stops for 4 seconds, and its sound waits",
      params: {
        timeline: "main",
        clip: "clip_interview",
        at: "10",
        duration: "4",
        together: ["clip_voice"],
      },
    },
    {
      title: "The last frames stand still",
      params: { timeline: "main", clip: "clip_interview", at: "14", mode: "rest" },
    },
  ],

  "ops.clip.slip.summary":
    "slips clips: where they are and how long stay, what they show goes later or earlier within them",
  "ops.clip.slip.description":
    "Slips clips, as video editors do: each stays where it is on the timeline and as long, and shows what is by seconds later in its media (earlier for less than 0), as if its media moved the other way under it: its offset goes up by by. Keyframes are on the clip's clock and go with what it shows. Effects and transitions stay with the clip. Clips that are linked change only when listed; list the picture and the sound of a video together to keep them in step. Video and sound cannot slip to before their media starts nor past its end, and when one of the clips cannot, none changes. Colors, still images and captions show the same at any moment: their keyframes go along by as much.",
  "ops.clip.slip.params.clips": "Clip ids (aq_timeline_read), each once; the linked clips too.",
  "ops.clip.slip.params.by":
    'Seconds as a string, such as "1.5"; less than 0 shows what is earlier.',
  "ops.clip.slip.errors.not-found": "There is no timeline or clip with this id.",
  "ops.clip.slip.errors.source-start":
    "A clip would show from before its media starts (the error names it).",
  "ops.clip.slip.errors.source-end":
    "A clip would show past the end of its media (the error names it); only a clip with loop: true goes on past it.",
  "ops.clip.slip.examples": [
    {
      title: "The music bed plays from 2 seconds further into its file, where it is",
      params: { timeline: "main", clips: ["clip_bed"], by: "2" },
    },
  ],

  "ops.clip.slide.summary":
    "slides clips; the clips right next to them on their track get longer and shorter to make up",
  "ops.clip.slide.description":
    "Slides clips, as video editors do: each moves by by seconds as it is, with what it shows, its keyframes and effects, and the clip right before it on its track ends by as much later (earlier for less than 0) and the clip right after it starts by as much later, so that together they take the same time as before; what those two show stays where it is. Listed clips right next to each other on a track slide as one block. Where a block has empty time on a side, that gets shorter or longer instead; a clip past it in the way makes it fail with overlap, and so does a clip next to it that would have no time left. A clip that gets longer cannot show from before its media starts nor past its end. Linked clips change only when listed; list the picture and the sound of a video together to keep them in step. Joins at the edges stay, shorter if they have to be; one that has no room left is removed, and the result lists it.",
  "ops.clip.slide.params.clips": "Clip ids (aq_timeline_read), each once; the linked clips too.",
  "ops.clip.slide.params.by": 'Seconds as a string, such as "0.5"; less than 0 slides earlier.',
  "ops.clip.slide.errors.not-found": "There is no timeline or clip with this id.",
  "ops.clip.slide.errors.invalid-value": "A clip would start before 0.",
  "ops.clip.slide.errors.source-start":
    "A clip right next to them would start before its media starts (the error names it).",
  "ops.clip.slide.errors.source-end":
    "A clip right next to them would go on past the end of its media (the error names it).",
  "ops.clip.slide.errors.overlap":
    "A clip would run into another one, or a clip right next to them would have no time left (the error names both).",
  "ops.clip.slide.examples": [
    {
      title: "The color card a second earlier: the clip before it ends a second earlier",
      params: { timeline: "main", clips: ["clip_idea"], by: "-1" },
    },
  ],

  "ops.clip.roll.summary":
    "moves the cut between two clips: one gets longer and the other shorter, together as long",
  "ops.clip.roll.description":
    "A roll edit, as video editors have it: the first of edges goes to at, and the edge of the clip right next to it on its track goes there too, so that one clip gets longer and the other shorter and the two take the same time as before; what each shows stays where it is on the timeline. The other edges move by as much as the first, each with the clip next to it, such as the sound linked to a picture where it ends elsewhere; list the linked clips there to keep them in step. An edge with no clip right next to it is trimmed as clip.trim does, and a clip in the way makes it fail with overlap. A clip cannot show from before its media starts nor past its end, nor get to no time. A join on the cut goes along, shorter if it has to be; one that has no room left is removed, and the result lists it.",
  "ops.clip.roll.params.edges":
    'Each {"clip":id,"edge":"start"|"end"}; the first goes to at, the others by as much.',
  "ops.clip.roll.fields.edges.clip": "Clip id (aq_timeline_read).",
  "ops.clip.roll.fields.edges.edge": '"start" or "end" of the clip.',
  "ops.clip.roll.params.at": "Moment of the timeline the first edge goes to, seconds.",
  "ops.clip.roll.errors.not-found": "There is no timeline or clip with this id.",
  "ops.clip.roll.errors.invalid-value":
    "A clip would start before 0, or its end would not be after its start.",
  "ops.clip.roll.errors.source-start":
    "A clip would start before its media starts (the error names it).",
  "ops.clip.roll.errors.source-end":
    "A clip would go on past the end of its media (the error names it).",
  "ops.clip.roll.errors.overlap":
    "An edge with nothing right next to it would run into another clip (the error names both).",
  "ops.clip.roll.examples": [
    {
      title: "The cut between the animation and the color card half a second earlier",
      params: {
        timeline: "main",
        edges: [{ clip: "clip_lottie", edge: "end" }],
        at: "9.5",
      },
    },
  ],

  "ops.clip.split.summary": "cuts a clip in two at a moment of the timeline",
  "ops.clip.split.description":
    "Cuts a clip in two at at, a moment of the timeline inside it. The first part keeps the id; the part after the cut is a new clip, with the id piece if given. Both parts keep all keyframes; the first keeps the enter transition and the second the exit one. What a caption says is divided between the two parts, as caption.split does; a title keeps all of its text in both. Clips linked to it (same link) are cut at the same moment too, except those in keep, and the parts after the cut get a new link of their own.",
  "ops.clip.split.fields.keep": "Linked clip ids that stay whole and keep their link.",
  "ops.clip.split.errors.not-found": "There is no timeline or clip with this id.",
  "ops.clip.split.errors.invalid-value": "at is not inside the clip.",
  "ops.clip.split.errors.id-taken":
    "A section, track or clip of the timeline has the id of piece already.",
  "ops.clip.split.examples": [
    {
      title: "A cut at 10 seconds",
      params: { timeline: "main", clip: "clip_interview", at: "10" },
    },
    {
      title: "A cut with an id for the part after it",
      params: { timeline: "main", clip: "clip_interview", at: "10", piece: "clip_interview_b" },
    },
  ],

  "ops.clip.link.summary":
    "links clips into a group of their own, like the picture and sound of a video",
  "ops.clip.link.description":
    "Gives the clips one new link, which the result names. People select, move, trim and cut linked clips together in the editor; operations change only the clips they list. A group that the clips leave and that would keep one clip loses its link as well.",
  "ops.clip.link.params.clips": "Clip ids (aq_timeline_read), at least two, each once.",
  "ops.clip.link.errors.not-found": "There is no timeline or clip with this id.",
  "ops.clip.link.examples": [
    {
      title: "A picture and a sound that belong together",
      params: { timeline: "main", clips: ["clip_logo", "clip_hit"] },
    },
  ],

  "ops.clip.unlink.summary": "takes clips out of their linked groups",
  "ops.clip.unlink.description":
    "Takes the link away from the clips, which then go on their own in the editor, such as the sound of a video apart from its picture. A group that keeps one clip loses its link as well. Clips without a link stay as they are.",
  "ops.clip.unlink.params.clips": "Clip ids (aq_timeline_read), each once.",
  "ops.clip.unlink.errors.not-found": "There is no timeline or clip with this id.",
  "ops.clip.unlink.examples": [
    {
      title: "The sound apart from its picture",
      params: { timeline: "main", clips: ["clip_interview_audio"] },
    },
  ],

  "ops.property.edit.summary":
    "sets properties of clips, of tracks of sound or captions and of the master, and their keyframes, in one step",
  "ops.property.edit.description":
    'Changes properties of clips: values that can change over time with keyframes, such as opacity, transform.x, param.<scene param> or effect.<effect id>.<parameter> (topic "howto/keyframes"). edits run in order as one step, each on what the ones before made, and can be about several clips of the timeline. Each edit names the clip (owner), the property (path) and what to do (op): "set" the whole property to a value or keyframes, "clear" it, "write" a value at a time (a keyframe there when it has keyframes, else the value), "setKey" a keyframe, "removeKey", "moveKey", "putKeys" (whole keyframes in place of what is at those times), "setInterp" (how keyframes go on to the next), "setExtend" (what it does before the first keyframe and after the last: hold, loop, pingpong, continue), "setNoise" (shaking on top, or null to stop it) or "retimeKeys" (stretch, squeeze, move or reverse keyframes in time, keeping their values; the result lists in removed the keyframes that gave way where one landed), as topic "types/PropertyEdit" has it. Keyframe times are on the clip\'s clock (topic "howto/times"). An owner {"track": id} is a track of sound: only audio.volume, audio.pan and effect.<effect id>.<parameter>, keyframe times on the timeline; or a track of captions: text.*, transform.* and opacity for all of its captions, without keyframes. An owner {"master": true} is the master of the timeline: audio.volume, limit.on, limit.ceiling and effect.<effect id>.<parameter>, keyframe times on the timeline (topic "howto/mixing"). aq_object_read gives the properties a clip has and those its scene describes.',
  "ops.property.edit.errors.not-found":
    "There is no timeline or clip with this id, or an edit is about a keyframe at a time where there is none (the error gives the time).",
  "ops.property.edit.errors.invalid-value":
    "A value does not fit the property (the error says why), the path is no property, two keyframes would be at one time, setExtend and setNoise do not fit the property, or retimeKeys maps from or onto a single moment or lands two keyframes on one frame (the error says why).",
  "ops.property.edit.errors.not-animatable":
    "A property that cannot have keyframes gets them, such as fit, or any of a track of captions.",
  "ops.property.edit.errors.frozen-content":
    "Keyframes inside of what a frozen clip shows (param., object., element.): it stands still.",
  "ops.property.edit.errors.unknown-font":
    "text.font or text.second.font names a font that neither the project nor the editor has.",
  "ops.property.edit.errors.wrong-target":
    "An edit of a track or the master is about a property it does not have (a track of sound: audio.volume, audio.pan, effect.*; a track of captions: text.*, transform.*, opacity; the master: audio.volume, limit.on, limit.ceiling, effect.*), or about a track of video.",
  "ops.property.edit.examples": [
    {
      title: "A property that fades in with two keyframes",
      params: {
        timeline: "main",
        edits: [
          {
            owner: { clip: "clip_title" },
            path: "opacity",
            op: "set",
            value: {
              keys: [
                { time: "0", value: 0 },
                { time: "1", value: 1 },
              ],
            },
          },
        ],
      },
    },
    {
      title: "A parameter of a scene, and a keyframe added with an ease out",
      params: {
        timeline: "main",
        edits: [
          { owner: { clip: "clip_title" }, path: "param.size", op: "set", value: 72 },
          { owner: { clip: "clip_title" }, path: "opacity", op: "setKey", time: "2", value: 0.5 },
          {
            owner: { clip: "clip_title" },
            path: "opacity",
            op: "setInterp",
            times: ["2"],
            ease: { interp: "bezier", out: [0.42, 0] },
          },
        ],
      },
    },
    {
      title: "The music down by 12 dB under the voice from 4 s to 9 s on the timeline",
      params: {
        timeline: "main",
        edits: [
          {
            owner: { track: "track_music" },
            path: "audio.volume",
            op: "set",
            value: {
              keys: [
                { time: "3.5", value: 0 },
                { time: "4", value: -12 },
                { time: "9", value: -12 },
                { time: "9.5", value: 0 },
              ],
            },
          },
        ],
      },
    },
  ],

  "ops.property.rename.summary":
    "gives properties of a clip another path, with their keyframes, after code renamed what they are about",
  "ops.property.rename.description":
    'Moves the values and keyframes of properties of a clip to another path, as one step: for scene code that renamed an object or a property, such as object.arm.* to object.arm_l.*. A path that ends in ".*" moves everything under it. scale and offset convert numbers: what is stored becomes value × scale + offset. Two properties can swap paths in one step.',
  "ops.property.rename.errors.not-found":
    "There is no timeline or clip with this id, or the clip has no property at from.",
  "ops.property.rename.errors.invalid-value":
    "to is no property path, a property would get its own path, the same property is renamed twice, or two would get one path.",
  "ops.property.rename.errors.path-taken":
    "The clip has a property at to already, and it does not move away.",
  "ops.property.rename.errors.not-animatable":
    "The new path is a property that cannot have keyframes, and the old one had them.",
  "ops.property.rename.examples": [
    {
      title: "One property",
      params: {
        timeline: "main",
        renames: [{ owner: { clip: "clip_title" }, from: "param.size", to: "param.fontSize" }],
      },
    },
  ],

  "ops.text.add.summary": "puts a text on the picture: a title, a name, a note",
  "ops.text.add.description":
    "Adds a text over the picture as one step: a text clip on a video track, with a style, a place and a way to come and go. Without track it goes on the front video track where that holds only texts and is free at that time, and otherwise on a new video track in front of all; the result gives the clip and the track. A style sets how the text looks, its place, and how it comes in; what place, enter and properties say goes before it. For what is said, there are captions (caption.add).",
  "ops.text.add.params.text": "What it says.",
  "ops.text.add.params.start": "Start, seconds.",
  "ops.text.add.params.duration": 'Seconds; "4" by default.',
  "ops.text.add.params.track": "Default: the front one of texts, or a new one.",
  "ops.text.add.params.style": '"title", "lower-third"…: topic "howto/text".',
  "ops.text.add.params.place": "Part of the picture; default: that of the style.",
  "ops.text.add.params.enter": 'How it comes: a type such as "text-rise", or a Transition.',
  "ops.text.add.params.exit": "How it goes, as enter.",
  "ops.text.add.params.emphasis": "Words that stand out.",
  "ops.text.add.params.second": "Another language, below.",
  "ops.text.add.params.properties": "Other properties, by path.",
  "ops.text.add.errors.not-found": "There is no timeline or track with this id.",
  "ops.text.add.errors.id-taken": "A section, track or clip of the timeline has this id already.",
  "ops.text.add.errors.invalid-value": "A property or a value of a transition does not fit.",
  "ops.text.add.errors.transition-missing": "There is no such transition for an edge.",
  "ops.text.add.errors.transition-unsupported": "The transition is not for texts.",
  "ops.text.add.errors.wrong-track": "The track is one of sound.",
  "ops.text.add.errors.overlap": "Another clip is on that track at that time.",
  "ops.text.add.errors.unknown-text-style": "There is no style by this name.",
  "ops.text.add.errors.unknown-font": "There is no font by this name.",
  "ops.text.add.examples": [
    {
      title: "A name at the lower left",
      params: {
        timeline: "main",
        text: "Marie Curie\nPhysicist",
        start: "2",
        duration: "5",
        style: "lower-third",
      },
    },
  ],

  "ops.text.style.summary": "gives texts another look, or that of another text",
  "ops.text.style.description":
    "Changes how text clips, captions or a whole track of captions look, and nothing else: words, times, place and transform stay. All of the old look goes, single properties too, but a style leaves what words do as they are said (text.speaking.*, text.spoken.color); from brings that as well. A way of coming in that a style brought becomes that of the new style; one that was chosen stays. On a track it sets the look of all captions that say none themselves; captions listed in clips keep their look from then on, whatever the track gets. style and from: one of the two; clips and track: one of the two.",
  "ops.text.style.params.clips": "Text clips; or track.",
  "ops.text.style.params.track": "A track of captions; or clips.",
  "ops.text.style.params.style": 'Topic "howto/text"; or from.',
  "ops.text.style.params.from": "A text to look like; or style.",
  "ops.text.style.errors.not-found": "There is no timeline, track or clip with this id.",
  "ops.text.style.errors.invalid-value": "A value of the look does not fit.",
  "ops.text.style.errors.not-text": "A clip is no text, or the track is not one of captions.",
  "ops.text.style.errors.unknown-text-style": "There is no style by this name.",
  "ops.text.style.examples": [
    {
      title: "All captions of a track on a dark bar",
      params: { timeline: "main", track: "track_captions", style: "caption-bar" },
    },
  ],

  "ops.caption.add.summary": "adds captions to a track of captions, or to a new one",
  "ops.caption.add.description":
    "Adds captions as one step: clips with text on a track of captions, which has how they look. An item without end goes on to the start of the next one, and the last one as long as reading it takes. Without track they go on the first track of captions, or on a new one where the timeline has none; the result gives the track and the ids, in the order of items. Captions of one track cannot overlap: caption-overlap lists all that would, with how far; up to 0.05 seconds is taken as rounding and lined up. replace: true first takes away what is on the track from the first start to the last end. Where every caption of the track has words with moments (words, topic types/ClipSource), new ones get them too, spread evenly. Up to 1000 items.",
  "ops.caption.add.params.items":
    'Each {"start","end"?,"text","second"?}; end: the next start by default; second: another language, below.',
  "ops.caption.add.params.track": "A track of captions; default: the first, or a new one.",
  "ops.caption.add.params.replace": "true removes the captions there first.",
  "ops.caption.add.fields.items.start": 'Start on the timeline, seconds as a string: "12.5".',
  "ops.caption.add.fields.items.end":
    "End on the timeline; without it, the start of the next one, and for the last one as long as reading it takes.",
  "ops.caption.add.fields.items.text": "What it says; a new line in it is a new line.",
  "ops.caption.add.fields.items.second": "The same in another language, shown below it.",
  "ops.caption.add.errors.not-found": "There is no timeline or track with this id.",
  "ops.caption.add.errors.invalid-value": "The end of an item is not after its start.",
  "ops.caption.add.errors.wrong-track": "The track is not one of captions.",
  "ops.caption.add.errors.caption-overlap":
    "Items would overlap each other, or captions that are on the track already.",
  "ops.caption.add.examples": [
    {
      title: "Three captions, each up to the next one",
      params: {
        timeline: "main",
        items: [
          { start: "10", text: "Atoms are very small" },
          { start: "12.4", text: "and mostly empty" },
          {
            start: "14",
            end: "16",
            text: "But they hold together",
            second: "Mais ils tiennent bon",
          },
        ],
      },
    },
  ],

  "ops.caption.update.summary": "changes texts and times of captions, many at once",
  "ops.caption.update.description":
    "Changes captions by their ids, as one step. What an item leaves out stays: with only start, the end stays where it is. Times are checked once all are in place, so that two captions can change places in one call. Words with moments of their own (words, topic types/ClipSource) keep them where they are still in the text, and new ones get theirs from those around them.",
  "ops.caption.update.params.items":
    'Each {"id","text"?,"second"?,"start"?,"end"?}; second "" takes it away.',
  "ops.caption.update.fields.items.id": "Clip id of the caption, each once.",
  "ops.caption.update.fields.items.text": "What it says from now on.",
  "ops.caption.update.fields.items.second": "The same in another language; empty takes it away.",
  "ops.caption.update.fields.items.start": "New start on the timeline, seconds.",
  "ops.caption.update.fields.items.end": "New end on the timeline, seconds.",
  "ops.caption.update.errors.not-found": "There is no timeline or clip with this id.",
  "ops.caption.update.errors.invalid-value": "The end of a caption would not be after its start.",
  "ops.caption.update.errors.wrong-track":
    "A clip is no caption: it is not on a track of captions.",
  "ops.caption.update.errors.caption-overlap": "Captions of one track would overlap.",
  "ops.caption.update.examples": [
    {
      title: "Another text, and a later end",
      params: {
        timeline: "main",
        items: [{ id: "clip_line", text: "Everything is made of atoms", end: "8.5" }],
      },
    },
  ],

  "ops.caption.split.summary": "cuts a caption in two, dividing its text",
  "ops.caption.split.description":
    "Cuts a caption in two and divides its text between them: nothing is lost or there twice. With at the text is cut by the moments of its words where it has them, and by the share of time otherwise, at the nearest mark or space, and not inside a word; with after it is cut right after those characters, and the moment follows from that. second is divided by the same share. A text that is one word stays whole in both. The first keeps the id.",
  "ops.caption.split.params.at": "Moment of the timeline; or after.",
  "ops.caption.split.params.after": "Last characters before the cut; or at.",
  "ops.caption.split.errors.not-found": "There is no timeline or clip with this id.",
  "ops.caption.split.errors.invalid-value":
    "Both of at and after are given or none, at is not inside the caption, or after leaves nothing for one of the two.",
  "ops.caption.split.errors.wrong-track": "The clip is no caption.",
  "ops.caption.split.errors.text-not-found": "The text of the caption does not have after in it.",
  "ops.caption.split.examples": [
    { title: "By time", params: { timeline: "main", clip: "clip_line", at: "6.5" } },
    {
      title: "By what it says",
      params: { timeline: "main", clip: "caption_small", after: "very small" },
    },
  ],

  "ops.caption.merge.summary": "puts neighboring captions together as one",
  "ops.caption.merge.description":
    "Puts captions of one track that follow each other together: the first one keeps its id and goes on to the end of the last one, with all of their texts. Chinese texts go together as they are, and words that spaces go around get one between them. second and words go along.",
  "ops.caption.merge.params.clips": "Caption ids, with none between them.",
  "ops.caption.merge.errors.not-found": "There is no timeline or clip with this id.",
  "ops.caption.merge.errors.invalid-value":
    "One of them has no text that can be put together with another.",
  "ops.caption.merge.errors.wrong-track": "One of the clips is no caption.",
  "ops.caption.merge.errors.not-adjacent":
    "The captions are on different tracks, or another one is between them.",
  "ops.caption.merge.examples": [
    {
      title: "Two captions as one",
      params: { timeline: "main", clips: ["caption_small", "caption_empty"] },
    },
  ],

  "ops.caption.shift.summary": "moves the captions of a track earlier or later",
  "ops.caption.shift.description":
    "Moves the captions of a track by by seconds, less than 0 for earlier. from and to limit it to captions that start from from on and before to; those that stay cannot be in the way.",
  "ops.caption.shift.params.track": "A track of captions.",
  "ops.caption.shift.params.by": 'Seconds; "-0.5" is earlier.',
  "ops.caption.shift.params.from": "Only captions starting from here on.",
  "ops.caption.shift.params.to": "Only captions starting before this.",
  "ops.caption.shift.errors.not-found": "There is no timeline or track with this id.",
  "ops.caption.shift.errors.invalid-value": "A caption would start before the timeline does.",
  "ops.caption.shift.errors.wrong-track": "The track is not one of captions.",
  "ops.caption.shift.errors.caption-overlap": "Captions that move would run into some that stay.",
  "ops.caption.shift.examples": [
    {
      title: "All captions of a track 0.3 seconds earlier",
      params: { timeline: "main", track: "track_captions", by: "-0.3" },
    },
  ],

  "ops.caption.replace.summary": "replaces a text in captions, wherever it is",
  "ops.caption.replace.description":
    "Puts with in place of find in what captions say, everywhere it is, exactly as written: case counts. The result gives the captions that changed. An empty with takes it away.",
  "ops.caption.replace.params.find": "Exactly as written.",
  "ops.caption.replace.params.with": "May be empty.",
  "ops.caption.replace.params.track": "Default: all tracks of captions.",
  "ops.caption.replace.params.in": '"text" or "second"; default: both.',
  "ops.caption.replace.errors.not-found": "There is no timeline or track with this id.",
  "ops.caption.replace.errors.wrong-track": "The track is not one of captions.",
  "ops.caption.replace.errors.text-not-found": "No caption has find in it.",
  "ops.caption.replace.examples": [
    {
      title: "A word in all captions",
      params: { timeline: "main", find: "small", with: "tiny" },
    },
  ],

  "ops.caption.import.summary": "adds the subtitles of an SRT or WebVTT file as captions",
  "ops.caption.import.description":
    "Reads an SRT or WebVTT file and adds its subtitles as captions: text is what the file says, or file its path in the project folder. Subtitles that overlap others go on another track of captions, which shows them a line higher. A file with Chinese and another language in each subtitle gets the second one as second; bilingual says so or not. Entries that cannot be read are left out, and the result lists them by line. Without track they go on a track of captions with nothing in the way, or a new one.",
  "ops.caption.import.params.text": "What the file says; or file.",
  "ops.caption.import.params.file": "Its path in the project folder; or text.",
  "ops.caption.import.params.track": "A track of captions; default: one that is free.",
  "ops.caption.import.params.start": "Where 0 of the file goes; default 0.",
  "ops.caption.import.params.bilingual":
    "Whether second lines are another language; default: as the file looks.",
  "ops.caption.import.params.encoding": 'Of file, such as "big5"; default: UTF-8 or GB18030.',
  "ops.caption.import.errors.not-found": "There is no timeline or track with this id.",
  "ops.caption.import.errors.invalid-value": "Both of text and file are given, or none.",
  "ops.caption.import.errors.wrong-track": "The track is not one of captions.",
  "ops.caption.import.errors.caption-overlap":
    "Captions on the given track are in the way; without track they go on another one.",
  "ops.caption.import.errors.not-subtitles": "There is no subtitle in there that can be read.",
  "ops.caption.import.examples": [
    {
      title: "Two subtitles, 10 seconds into the timeline",
      params: {
        timeline: "main",
        text: "1\n00:00:00,000 --> 00:00:02,000\nAtoms are very small\n\n2\n00:00:02,000 --> 00:00:04,500\nand mostly empty\n",
        start: "10",
      },
    },
  ],

  "ops.caption.fromScript.summary": "cuts a script into captions over a stretch of time",
  "ops.caption.fromScript.description":
    "Cuts a script into captions, at new lines, at the end of sentences, and at commas or between words where it would get longer than maxChars, and lays them over the time from start to end, each as long as there is of it to say. Where every other line is the one before it in another language, the two become one caption with a second. Nothing of the script is lost. The times are estimates: where the voice says something else, caption.update puts them right.",
  "ops.caption.fromScript.params.text": "The script.",
  "ops.caption.fromScript.params.start": "Start of the first caption.",
  "ops.caption.fromScript.params.end": "End of the last caption.",
  "ops.caption.fromScript.params.track": "A track of captions; default: the first, or a new one.",
  "ops.caption.fromScript.params.maxChars":
    "Longest caption, in Chinese characters (a letter is half of one); default 18, 14 for a high picture.",
  "ops.caption.fromScript.params.bilingual":
    "Whether every other line is another language; default: as it looks.",
  "ops.caption.fromScript.errors.not-found": "There is no timeline or track with this id.",
  "ops.caption.fromScript.errors.invalid-value": "end is not after start.",
  "ops.caption.fromScript.errors.wrong-track": "The track is not one of captions.",
  "ops.caption.fromScript.errors.caption-overlap":
    "Captions that are on the track already are in that time.",
  "ops.caption.fromScript.examples": [
    {
      title: "A script over 10 seconds",
      params: {
        timeline: "main",
        text: "Atoms are very small. If one were as big as an apple, an apple would be as big as the Earth.",
        start: "10",
        end: "20",
      },
    },
  ],

  "ops.marker.add.summary": "adds a marker to a timeline",
  "ops.marker.add.description":
    "Adds a marker at a moment of the timeline, with a name and a note to find it by, or a stretch with duration. Markers have ids among themselves.",
  "ops.marker.add.params.duration": "Length, seconds, for a stretch.",
  "ops.marker.add.errors.not-found": "There is no timeline with this id.",
  "ops.marker.add.errors.id-taken": "There is a marker with this id already.",
  "ops.marker.add.examples": [
    { title: "A marker at 12 seconds", params: { timeline: "main", time: "12", name: "Drop" } },
    {
      title: "A stretch of 4 seconds with a note and a color",
      params: {
        timeline: "main",
        id: "marker_chorus",
        time: "8",
        duration: "4",
        name: "Chorus",
        note: "Second verse starts after it",
        color: "#ff6b8a",
      },
    },
  ],

  "ops.marker.update.summary": "changes the time, name, note, color or duration of a marker",
  "ops.marker.update.description":
    "Changes fields of a marker; what changes leaves out stays as it is. clear takes away the name, note, color or duration; without a duration it is a point.",
  "ops.marker.update.params.clear": 'Fields to take away: "name", "note", "color", "duration".',
  "ops.marker.update.errors.not-found": "There is no timeline or marker with this id.",
  "ops.marker.update.examples": [
    {
      title: "A marker at another time",
      params: { timeline: "main", marker: "marker_turn", changes: { time: "6" } },
    },
    {
      title: "A stretch that becomes a point",
      params: { timeline: "main", marker: "marker_turn", changes: {}, clear: ["duration"] },
    },
  ],

  "ops.marker.remove.summary": "removes a marker",
  "ops.marker.remove.description": "Takes a marker away.",
  "ops.marker.remove.errors.not-found": "There is no timeline or marker with this id.",
  "ops.marker.remove.examples": [
    { title: "A marker", params: { timeline: "main", marker: "marker_hook" } },
  ],
} satisfies TextTable;
