"""Makes files/, src/catalog.ts and src/characters.ts from the original fonts. Run it with make.sh.

A file in files/ never changes once projects can have it: they name it by what is in it, and keep
their picture. To take in more characters or a newer font, give it another number (`version`) and
leave the old one where it is. This refuses to write anything else over a file that is there.
"""

import base64
import hashlib
import io
import json
import os
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

from fontTools import subset
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

ROOT = Path(__file__).resolve().parent.parent
FILES = ROOT / "files"
CACHE = Path(os.environ.get("AQ_FONT_CACHE", "/tmp/aq-fonts"))

GOOGLE = "https://raw.githubusercontent.com/google/fonts/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl"
SMILEY = "https://raw.githubusercontent.com/atelier-anchor/smiley-sans/v2.0.1"
SMILEY_ZIP = "https://github.com/atelier-anchor/smiley-sans/releases/download/v2.0.1/smiley-sans-v2.0.1.zip"
WENKAI = "https://raw.githubusercontent.com/lxgw/LxgwWenKai-Lite/v1.530"
WENKAI_FILE = "https://github.com/lxgw/LxgwWenKai-Lite/releases/download/v1.530/LXGWWenKaiLite-Regular.ttf"
UNIHAN = "https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip"

# What each address has to give, or nothing gets made.
SHA256 = {
    f"{GOOGLE}/notosanssc/NotoSansSC%5Bwght%5D.ttf": "a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da",
    f"{GOOGLE}/notoserifsc/NotoSerifSC%5Bwght%5D.ttf": "050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9",
    f"{GOOGLE}/lxgwmarkergothic/LXGWMarkerGothic-Regular.ttf": "e6a55cfd5f18dc393f92670a164397a69242cb4eabe1d3feb5dc22fc4947a8ba",
    f"{GOOGLE}/zcoolkuaile/ZCOOLKuaiLe-Regular.ttf": "812a6fc1fe54b6d73a419245c32dfeba8aa33104d5be90d1cf6af082007cb71d",
    f"{GOOGLE}/zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf": "54f0c0df4308cd74cd0f2fd3494ae054dbc4a1fd6fa7d71f4807eb4cdd8b4136",
    f"{GOOGLE}/mashanzheng/MaShanZheng-Regular.ttf": "6d2546bb189c732a8ca29af9e22457b152387d158aa459e4ac2ce1e51788b7fb",
    f"{GOOGLE}/notocoloremoji/NotoColorEmoji-Regular.ttf": "4d82a18d8d95f60ba883ce242bbadbf84a576e987745dd7ba38d71c67cff2d73",
    SMILEY_ZIP: "299c0be6c960ae37361762eca76f7d0cd516615435bb96c0d4b98a1e70178a07",
    WENKAI_FILE: "f799a538a3355877e597a0ae04050e897932c9ae7689eb9227c2953c5dd549ea",
    UNIHAN: "f7a48b2b545acfaa77b2d607ae28747404ce02baefee16396c5d2d7a8ef34b5e",
}

# The words of the licence itself, the same in every one of these files: only what stands before
# them differs, which says whose it is and which names are reserved.
OFL_BODY_SHA256 = "a4915a2dcd67c648b73ad8364858cba28bbfb700e62ca5847e2c30544066e01a"

# In the order people get to choose from. `keep` says which characters come along: "default" and
# "8105" are the tables below, "all" is everything the font has. "as is" is the official file, byte
# for byte, because a font that got changed must not go by a name its licence reserves.
FONTS = [
    dict(slug="noto-sans-sc", version=1, family="Noto Sans SC", label="思源黑体", keep="default",
         aliases=["思源黑体", "Noto Sans CJK SC"], weight=[100, 900],
         url=f"{GOOGLE}/notosanssc/NotoSansSC%5Bwght%5D.ttf", license=f"{GOOGLE}/notosanssc/OFL.txt"),
    dict(slug="noto-serif-sc", version=1, family="Noto Serif SC", label="思源宋体", keep="8105",
         aliases=["思源宋体", "Noto Serif CJK SC"], weight=[200, 900],
         url=f"{GOOGLE}/notoserifsc/NotoSerifSC%5Bwght%5D.ttf", license=f"{GOOGLE}/notoserifsc/OFL.txt"),
    dict(slug="smiley-sans", version=1, family="得意黑", label="得意黑", keep="as is",
         aliases=["Smiley Sans"], reserved=["Smiley", "得意黑"],
         url=SMILEY_ZIP, member="SmileySans-Oblique.ttf.woff2", license=f"{SMILEY}/LICENSE"),
    dict(slug="lxgw-wenkai-lite", version=1, family="霞鹜文楷", label="霞鹜文楷", keep="as is",
         aliases=["LXGW WenKai Lite", "LXGW WenKai", "霞鹜文楷 Lite"], reserved=["霞鹜", "LXGW"],
         url=WENKAI_FILE, license=f"{WENKAI}/OFL.txt"),
    dict(slug="lxgw-marker-gothic", version=1, family="霞鹜漫黑", label="霞鹜漫黑", keep="8105",
         aliases=["LXGW Marker Gothic"],
         url=f"{GOOGLE}/lxgwmarkergothic/LXGWMarkerGothic-Regular.ttf", license=f"{GOOGLE}/lxgwmarkergothic/OFL.txt"),
    dict(slug="zcool-kuaile", version=1, family="站酷快乐体", label="站酷快乐体", keep="all",
         aliases=["ZCOOL KuaiLe"],
         url=f"{GOOGLE}/zcoolkuaile/ZCOOLKuaiLe-Regular.ttf", license=f"{GOOGLE}/zcoolkuaile/OFL.txt"),
    dict(slug="zcool-qingke-huangyou", version=1, family="站酷庆科黄油体", label="站酷庆科黄油体", keep="all",
         aliases=["ZCOOL QingKe HuangYou"],
         url=f"{GOOGLE}/zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf", license=f"{GOOGLE}/zcoolqingkehuangyou/OFL.txt"),
    dict(slug="ma-shan-zheng", version=1, family="马善政毛笔楷书", label="马善政毛笔楷书", keep="all",
         aliases=["Ma Shan Zheng"],
         url=f"{GOOGLE}/mashanzheng/MaShanZheng-Regular.ttf", license=f"{GOOGLE}/mashanzheng/OFL.txt"),
    dict(slug="noto-color-emoji", version=1, family="Noto Color Emoji", label="Noto 彩色表情", keep="all",
         aliases=[], emoji=True,
         url=f"{GOOGLE}/notocoloremoji/NotoColorEmoji-Regular.ttf", license=f"{GOOGLE}/notocoloremoji/OFL.txt"),
]


def fetch(url: str) -> bytes:
    """What is at an address, checked, and kept for the next time."""
    kept = CACHE / hashlib.sha256(url.encode()).hexdigest()[:24]
    if not kept.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=300) as answer:
            kept.write_bytes(answer.read())
    content = kept.read_bytes()
    want = SHA256.get(url)
    if want and hashlib.sha256(content).hexdigest() != want:
        kept.unlink()
        sys.exit(f"{url} is not what it was")
    return content


def license_of(font: dict) -> bytes:
    """Its licence as its authors have it: it has to be the OFL 1.1, and to reserve what we know."""
    content = fetch(font["license"])
    text = content.decode("utf-8-sig")
    start = text.index("SIL OPEN FONT LICENSE Version 1.1")
    body = re.sub(r"\W+", " ", text[start:]).strip().lower()
    if hashlib.sha256(body.encode()).hexdigest() != OFL_BODY_SHA256:
        sys.exit(f"the licence of {font['slug']} is not the OFL 1.1")
    for name in font.get("reserved", []):
        if name not in text[:start]:
            sys.exit(f"the licence of {font['slug']} does not reserve {name}")
    if "Reserved Font Name" in text[:start] and font["keep"] != "as is":
        # Of these, Noto Sans SC reserves "Source", which is no part of any name it has here.
        reserved = re.findall(r"Reserved Font Names?\s+['‘“\"]([^'’”\"]+)", text[:start])
        names = " ".join([font["family"], font["label"], *font["aliases"]])
        if not reserved or any(name.lower() in names.lower() for name in reserved):
            sys.exit(f"{font['slug']} got changed and goes by a reserved name: {reserved}")
    return text.replace("\r\n", "\n").encode()


def table(encoding: str, first: range, second: range) -> set[int]:
    """The characters of an old two-byte character set."""
    found = set()
    for a in first:
        for b in second:
            try:
                found.add(ord(bytes([a, b]).decode(encoding)))
            except (UnicodeDecodeError, TypeError):
                pass
    return found


def tables() -> dict[str, set[int]]:
    unihan = zipfile.ZipFile(io.BytesIO(fetch(UNIHAN))).read("Unihan_OtherMappings.txt").decode()
    # 通用规范汉字表, all of it.
    tgh = {int(code, 16) for code in re.findall(r"^U\+([0-9A-F]+)\tkTGH\t", unihan, re.M)}
    if len(tgh) != 8105:
        sys.exit(f"the table of 8105 characters has {len(tgh)}")
    gb2312 = table("gb2312", range(0xA1, 0xF8), range(0xA1, 0xFF))
    big5 = table("big5", range(0xA1, 0xC7), range(0x40, 0xFF))
    elements = {ord(c) for c in "鿔鿭鿫鿏𬬻𬭊𬭳𬭛𬭶噁囧槑"}
    signs = {
        c
        for first, last in [
            (0x20, 0x24F),  # Latin, with its accents
            (0x2B0, 0x3FF),  # tone marks, Greek
            (0x1E00, 0x1EFF),  # Latin of Vietnamese and Pinyin
            (0x2000, 0x2BFF),  # punctuation, arrows, mathematics, shapes
            (0x3000, 0x33FF),  # kana, Bopomofo, units in one character
            (0xFE30, 0xFE4F),
            (0xFF00, 0xFFEF),
        ]
        for c in range(first, last + 1)
    }
    return {"8105": tgh | gb2312 | elements | signs, "default": tgh | gb2312 | big5 | elements | signs, "tgh": tgh}


def make_font(font: dict, original: bytes, keep: dict[str, set[int]]) -> bytes:
    if font["keep"] == "as is":
        return original
    made = TTFont(io.BytesIO(original), recalcTimestamp=False)
    if font.get("emoji"):
        # The same pictures once more, for browsers that cannot draw the other table.
        del made["SVG "]
    if font["keep"] in keep:
        options = subset.Options()
        options.layout_features = ["*"]
        # Who made it and under which licence stays in the file, which goes into projects alone.
        options.name_IDs = ["*"]
        options.name_languages = ["*"]
        options.notdef_outline = True
        options.recalc_timestamp = False
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=keep[font["keep"]])
        subsetter.subset(made)
    made.flavor = "woff2"
    out = io.BytesIO()
    made.save(out)
    return out.getvalue()


def ranges_of(codes: set[int]) -> list[list[int]]:
    ranges: list[list[int]] = []
    for code in sorted(codes):
        if ranges and ranges[-1][1] == code - 1:
            ranges[-1][1] = code
        else:
            ranges.append([code, code])
    return ranges


def packed(codes: set[int]) -> str:
    """Ranges as differences, seven bits to a byte, see `packRanges` in covers.ts."""
    out = bytearray()

    def put(number: int) -> None:
        while number > 127:
            out.append(number & 127 | 128)
            number >>= 7
        out.append(number)

    before = 0
    for first, last in ranges_of(codes):
        put(first - before)
        put(last - first)
        before = last
    return base64.b64encode(bytes(out)).decode()


def preview(font: dict, original: bytes) -> str:
    """Its name in itself, as one shape: to choose it without its file."""
    drawn = TTFont(io.BytesIO(original))
    glyphs = drawn.getGlyphSet(location={"wght": 500}) if "fvar" in drawn else drawn.getGlyphSet()
    cmap = drawn.getBestCmap()
    em = drawn["head"].unitsPerEm
    scale = 100 / em
    pen = SVGPathPen(glyphs, ntos=lambda n: f"{n:.1f}".rstrip("0").rstrip(".") if n % 1 else str(int(n)))
    x = 0.0
    top, bottom = 0.0, 0.0
    for char in font["label"]:
        glyph = glyphs[cmap[ord(char)]]
        glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, x, 88)))
        bounds = BoundsPen(glyphs)
        glyph.draw(bounds)
        if bounds.bounds:
            bottom, top = min(bottom, bounds.bounds[1] * scale), max(top, bounds.bounds[3] * scale)
        x += glyph.width * scale
    if top > 108 or bottom < -32:
        sys.exit(f"the name of {font['slug']} does not fit: {bottom} to {top}")
    # All of them the same height, so that the sizes in a list go together.
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -20 {round(x)} 140"><path d="{pen.getCommands()}"/></svg>\n'


def blank_font() -> bytes:
    """A font that has every character, as nothing at all: what stands last in a list of fonts, so
    that no font of the computer ever fills in. A character that comes from it has no width."""
    builder = FontBuilder(1000, isTTF=True)
    builder.setupGlyphOrder([".notdef", "blank"])
    builder.setupCharacterMap({0x20: "blank"})
    pen = TTGlyphPen(None)
    pen.moveTo((0, 0))
    pen.lineTo((0, 1))
    pen.lineTo((1, 0))
    pen.closePath()
    dot = pen.glyph()
    builder.setupGlyf({".notdef": dot, "blank": dot})
    builder.setupHorizontalMetrics({".notdef": (0, 0), "blank": (0, 0)})
    builder.setupHorizontalHeader(ascent=880, descent=-120)
    builder.setupNameTable({"familyName": "AQ Blank", "styleName": "Regular"})
    builder.setupOS2()
    builder.setupPost()
    every = CmapSubtable.newSubtable(13)
    every.platformID, every.platEncID, every.language = 3, 10, 0
    every.format, every.reserved, every.length, every.nGroups = 13, 0, 0, 0
    every.cmap = {c: "blank" for c in range(1, 0x110000) if not 0xD800 <= c <= 0xDFFF}
    builder.font["cmap"].tables = [every]
    builder.font["head"].created = builder.font["head"].modified = 3_800_000_000
    builder.font.recalcTimestamp = False
    builder.font.flavor = "woff2"
    out = io.BytesIO()
    builder.font.save(out)
    return out.getvalue()


def write(path: Path, content: bytes, final: bool = False) -> None:
    if final and path.exists() and path.read_bytes() != content and "--overwrite" not in sys.argv:
        sys.exit(f"{path.name} would change. Give it another version, or say --overwrite before anybody has it")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


def main() -> None:
    keep = tables()
    made = []
    for font in FONTS:
        ident = f"{font['slug']}@{font['version']}"
        original = fetch(font["url"])
        if "member" in font:
            archive = zipfile.ZipFile(io.BytesIO(original))
            original = archive.read(next(name for name in archive.namelist() if name.endswith(font["member"])))
        written = license_of(font)
        content = make_font(font, original, keep)
        kind = "woff2" if content[:4] == b"wOF2" else "ttf"
        write(FILES / f"{ident}.{kind}", content, final=True)
        write(FILES / f"{ident}.license.txt", written)
        if not font.get("emoji"):
            write(FILES / f"{ident}.svg", preview(font, original).encode())
        codes = set(TTFont(io.BytesIO(content)).getBestCmap())
        made.append((font, ident, f"{ident}.{kind}", content, codes))
        lacks = len(keep["tgh"] - codes)
        print(f"{ident}.{kind}: {len(content)} bytes, {len(codes)} characters, lacks {lacks} of 8105", flush=True)

    default = made[0][4]
    if keep["tgh"] - default:
        sys.exit(f"the default font lacks {''.join(map(chr, sorted(keep['tgh'] - default)))}")
    entries = []
    covers = {}
    # What only emoji have: of 1 and #, the default font has its own, which stays with the text.
    only_emoji = next(codes for font, _, _, _, codes in made if font.get("emoji")) - default
    for font, ident, file, content, codes in made:
        full = font is FONTS[0] or font.get("emoji")
        entries.append({
            "id": ident,
            "family": font["family"],
            "label": font["label"],
            "aliases": font["aliases"],
            "weight": font.get("weight", [400, 400]),
            "file": file,
            "hash": "sha256-" + base64.urlsafe_b64encode(hashlib.sha256(content).digest()).decode(),
            "size": len(content),
            "license": "OFL-1.1",
            **({"emoji": True} if font.get("emoji") else {}),
        })
        covers[ident] = packed(codes if full else codes - default)
    source = f"""// Made by scripts/make.py. Do not change it by hand.
import type {{ CatalogFont }} from "./types.ts";

export const CATALOG: readonly CatalogFont[] = {json.dumps(entries, ensure_ascii=False, indent=2)};

/** The characters that emoji have and the default font has not, as `packRanges` packs them. */
export const ONLY_EMOJI = {json.dumps(packed(only_emoji))};
"""
    write(ROOT / "src/catalog.ts", source.encode())
    characters = f"""// Made by scripts/make.py. Do not change it by hand.

/**
 * The characters each font of the catalog has, by its id, as `packRanges` packs them: all of them for
 * the default font and for emoji. The others only have here what the default font has not, which is
 * what it takes to tell whether a character shows at all.
 */
export const CHARACTERS: Readonly<Record<string, string>> = {json.dumps(covers, indent=2)};

/** A font with every character as nothing, as WOFF2 in Base64, see `blank_font` there. */
export const BLANK_FONT = {json.dumps(base64.b64encode(blank_font()).decode())};
"""
    write(ROOT / "src/characters.ts", characters.encode())


main()
