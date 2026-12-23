"""Makes src/samples.ts: a few characters of every font of the catalog, for pictures of how a text
would look without its whole file. Run it with samples.sh after a font of files/ came or changed, or
with other characters.
"""

import base64
import io
import json
import re
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent

# What the tiles of the text tab say, and one character that stands for any text.
WORDS = "文字标题副人名条身份注释重点引用综艺快讯漫画圆润霓虹毛笔鎏金轻语幕译128%Ag"


def ids() -> list[str]:
    catalog = (ROOT / "src/catalog.ts").read_text()
    fonts = re.findall(r'\{\n    id: "([^"]+)",(.*?)\n  \}', catalog, re.S)
    return [ident for ident, rest in fonts if "emoji: true" not in rest]


def sample(ident: str) -> str:
    [file] = [one for one in (ROOT / "files").glob(f"{ident}.*") if one.suffix in (".woff2", ".ttf")]
    font = TTFont(file)
    options = subset.Options(layout_features=["kern"], hinting=False, notdef_outline=False)
    options.name_IDs = []
    options.drop_tables += ["vhea", "vmtx", "VORG", "BASE", "DSIG", "meta"]
    subsetter = subset.Subsetter(options)
    subsetter.populate(text=WORDS)
    subsetter.subset(font)
    # A licence can reserve the name of its font for the font as it is: this one has another.
    for number, name in ((1, "AnimaQuill Sample"), (2, "Regular"), (4, "AnimaQuill Sample")):
        font["name"].setName(name, number, 3, 1, 0x409)
    # Characters without a look here would show as nothing at all.
    lacking = [char for char in WORDS if ord(char) not in font.getBestCmap()]
    if lacking:
        print(f"{ident} has no {''.join(lacking)}")
    font.flavor = "woff2"
    out = io.BytesIO()
    font.save(out)
    print(ident, len(out.getvalue()))
    return base64.b64encode(out.getvalue()).decode()


lines = "\n".join(f"  {json.dumps(ident)}:\n    {json.dumps(sample(ident))}," for ident in ids())
(ROOT / "src/samples.ts").write_text(
    f"""// Made by scripts/samples.py. Do not change it by hand.

/** The characters that every font here has. */
export const SAMPLE_CHARACTERS = {json.dumps(WORDS, ensure_ascii=False)};

/**
 * These characters of each font of the catalog, by its id, as WOFF2 in Base64: what pictures of
 * styles are drawn with, where the file of the font may never have been asked for. Each is under the
 * licence of its font, which is in `files/`.
 */
export const SAMPLES: Readonly<Record<string, string>> = {{
{lines}
}};
"""
)
