#!/usr/bin/env python3
"""원본 에셋 팩(zip을 푼 폴더) -> assets/ 변환.

  python3 -I tools/build_assets.py <에셋 폴더> <Hahmlet[wght].ttf>

- modern 스타일 SVG를 사용한다.
- 건물/조합 카드 앞면·뒷면의 알약 모양 시대/조합 뱃지를 제거한다.
- SVG 글자를 Hahmlet ExtraBold 윤곽선(path)으로 바꿔 어디서든 같은 글꼴로 보이게 한다.
- 일러스트 PNG를 WebP로 압축하고, 웹폰트를 서브셋한다.
필요 패키지: pillow fonttools brotli skia-pathops
"""
import json, re, shutil, sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import OverlapMode, instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools import subset
from PIL import Image

SRC, FONT = Path(sys.argv[1]), sys.argv[2]
OUT = Path(__file__).resolve().parent.parent / "assets"

# SVG에 쓰인 글자만 남긴 뒤 굵기를 고정하고 겹친 윤곽선을 합친다
used = {ord(c) for f in SRC.rglob("modern/svg/**/*.svg") for t in re.findall(r"<text[^>]*>([^<]*)<", f.read_text("utf-8")) for c in t}
font = TTFont(FONT)
_s = subset.Subsetter(); _s.populate(unicodes=used); _s.subset(font)
font = instantiateVariableFont(font, {"wght": 800}, overlap=OverlapMode.REMOVE)
glyphs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font["head"].unitsPerEm


def text_to_path(m):
    attrs = dict(re.findall(r'([\w-]+)="([^"]*)"', m.group(1)))
    s = m.group(2)
    if "진영" in s or s.startswith("진보 "):
        return ""  # 플레이어 이름과 진보 토큰은 게임 화면에서 직접 그린다
    size, x, y = float(attrs["font-size"]), float(attrs["x"]), float(attrs["y"])
    if "자원" in s:
        size *= 0.86
    sp, k = float(attrs.get("letter-spacing", 0)), size / upm
    if s == "★":
        import math
        cy, pts = y - size * 0.355, []
        for i in range(10):
            r = size * (0.46 if i % 2 == 0 else 0.19)
            a = math.pi * (i / 5 - 0.5)
            pts.append(f"{x + r * math.cos(a):.1f},{cy + r * math.sin(a):.1f}")
        return f'<polygon points="{" ".join(pts)}" fill="{attrs["fill"]}"/>'
    names = [cmap[ord(c)] for c in s]
    width = sum(glyphs[n].width * k + sp for n in names) - sp
    if attrs.get("text-anchor") == "middle":
        x -= width / 2
    d = []
    for n in names:
        pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
        glyphs[n].draw(TransformPen(pen, (k, 0, 0, -k, x, y)))
        d.append(pen.getCommands())
        x += glyphs[n].width * k + sp
    keep = "".join(f' {a}="{attrs[a]}"' for a in
                   ("fill", "fill-opacity", "stroke", "stroke-width", "paint-order", "stroke-linejoin", "opacity") if a in attrs)
    return f'<path d="{"".join(d)}"{keep}/>'


def convert(src: Path, dst: Path):
    svg = src.read_text("utf-8")
    if src.name.startswith("frame_") and src.name != "frame_wonder.svg":
        svg, n = re.subn(r"\s*<!-- Center Age Badge Pill Slot -->\s*<rect[^>]*/>", "", svg)
        assert n == 1, src
    if re.match(r"back_(age|guild)", src.name):
        svg, n = re.subn(r'\s*<rect x="210" y="675"[^>]*/>\s*<text[^>]*>[^<]*</text>', "", svg)
        assert n == 1, src
    if src.name == "board_military.svg":  # 약탈 토큰은 게임 중 사라지므로 화면에서 따로 그린다
        svg, n = re.subn(r'\s*<rect [^>]*height="38"[^>]*/>\s*<text[^>]*>-\d 코인</text>', "", svg)
        assert n == 4, n
    svg = re.sub(r"<text([^>]*)>([^<]*)</text>", text_to_path, svg)
    assert "<text" not in svg, src
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(svg, "utf-8")


for part in ("frames", "wonders", "boards", "icons", "tokens"):
    shutil.rmtree(OUT / part, ignore_errors=True)
    base = SRC / part / "modern" / "svg"
    for f in base.rglob("*.svg"):
        convert(f, OUT / part / f.relative_to(base))

(OUT / "art").mkdir(parents=True, exist_ok=True)
for f in list((SRC / "illustrations").glob("*.png")) + list((SRC / "illustrations/wonders").glob("*.png")):
    Image.open(f).convert("RGB").save(OUT / "art" / (f.stem + ".webp"), quality=80, method=6)

# 규칙 엔진용 데이터
cards = json.loads((SRC / "data/cards_73.json").read_text("utf-8"))["cards"]
extras = json.loads((SRC / "data/extras_data.json").read_text("utf-8"))
slim = [{"id": c["id"], "age": c["age"], "name": c["name"], "color": c["color"], "coins": c["cost"]["coins"],
         "res": c["cost"]["resources"], "from": c["chainFrom"], "to": c["chainTo"], "fx": c["effect"]} for c in cards]
rows = lambda xs: "[\n" + ",\n".join("  " + json.dumps(x, ensure_ascii=False) for x in xs) + "\n]"
wonders = [{k: w[k] for k in ("id", "name", "cost", "effects", "summaryKo")} for w in extras["wonders"]]
prog = [{k: p[k] for k in ("id", "name", "effect", "summaryKo")} for p in extras["progressTokens"]]
(OUT.parent / "js/data.js").write_text(
    "// tools/build_assets.py 가 생성한 파일\n"
    f"export const CARDS = {rows(slim)};\n\nexport const WONDERS = {rows(wonders)};\n\nexport const PROGRESS = {rows(prog)};\n", "utf-8")

# 웹폰트: KS X 1001 완성형 한글 + 라틴/기호
chars = set(range(0x20, 0x7F)) | {ord(c) for c in "·…–—‘’“”×→←↔▲▼★±"}
for hi in range(0xB0, 0xC9):
    for lo in range(0xA1, 0xFF):
        chars.add(ord(bytes([hi, lo]).decode("euc-kr")))
opt = subset.Options(); opt.flavor = "woff2"
f = instantiateVariableFont(TTFont(FONT), {"wght": (500, 800)})
s = subset.Subsetter(opt); s.populate(unicodes=chars); s.subset(f)
(OUT / "fonts").mkdir(exist_ok=True)
subset.save_font(f, str(OUT / "fonts/hahmlet.woff2"), opt)
