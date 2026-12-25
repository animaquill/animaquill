# Instructions for AI

This folder is an AnimaQuill project: a video made of timelines, clips, HTML scenes and code. The project format and the scene runtime are described in the AnimaQuill manual, which the aq_guide tool reads (topics "format/..." and "scene-runtime/...").

- Timelines, clips, keyframes, transitions and effects are changed with the aq_edit tool, not by writing their JSON files: aq_edit checks every change against the format and what others changed, and the user can undo it as one step.
- Code of scenes and sounds (files under scenes/, sounds/ and code/) and this file are text: aq_file_edit changes them, and so do your own file tools where you have them.
- After a change, aq_check_run lists what is wrong with the project.

## This project

竖屏 30 秒的模板：先抛问题，再给答案，最后留一句话。

- 三段用的是同一个场景「一句话」（`scenes/card`），字和颜色是每个片段的参数。多讲一段，就再加一个用它的片段。
- 大字里换行就是分行，一行接一行进来；一行放不下会自己折。写得短才看得清。
