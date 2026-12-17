"""Print a 4:5 travel poster from the UI's SQLite snapshot and local photos."""

from datetime import date
from functools import lru_cache
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from uuid import uuid4

from PIL import Image, ImageDraw, ImageFont, ImageOps


PALETTES = {
    "海盐白": ("#fffaf0", "#153735", "#ed643c"),
    "深海蓝": ("#122939", "#faf0d6", "#ffb16e"),
    "夕照橙": ("#ff794f", "#291e28", "#fff2c3"),
}
PAPER_NAMES = {"Sea salt": "海盐白", "Deep blue": "深海蓝", "Sunset": "夕照橙"}
FONTS = {
    "text": ("msyh.ttc", "PingFang.ttc", "NotoSansCJK-Regular.ttc", "NotoSansSC-Regular.ttf"),
    "title": ("msyhbd.ttc", "PingFang.ttc", "NotoSansCJK-Bold.ttc", "NotoSansSC-Bold.ttf"),
    "mono": ("consolab.ttf", "Menlo.ttc", "DejaVuSansMono-Bold.ttf"),
}


@lru_cache(maxsize=48)
def font(role, size, cjk=False):
    # A portable font beside the script also works on hosts without CJK fonts.
    local = Path(__file__).with_name("NotoSansSC-Regular.otf")
    if role != "mono" and local.is_file():
        return ImageFont.truetype(str(local), size)
    names = FONTS[role]
    if not cjk and role != "mono":
        names += ("DejaVuSans-Bold.ttf" if role == "title" else "DejaVuSans.ttf",)
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    if cjk:
        raise ValueError("请安装 Noto Sans CJK 字体后重试。中文照片标题需要本地中文字体。")
    return ImageFont.load_default(size=size)


def label(canvas, point, text, width, color, size, role="text", align="l"):
    cjk = role != "mono" and any(ord(c) > 0x2ff for c in text)
    face = font(role, size, cjk)
    while face.getlength(text) > width and size > 26:
        size -= 4
        face = font(role, size, cjk)
    if face.getlength(text) > width:
        while text and face.getlength(text + "...") > width:
            text = text[:-1]
        text += "..."
    canvas.text(point, text, fill=color, font=face, anchor=align + "m")


def picture(path, size):
    if not isinstance(path, str) or not re.fullmatch(r"asset/[\w-][\w .-]{0,159}\.(?i:jpg|jpeg|png|webp)", path):
        raise ValueError("请选择本地附件中的 JPG、PNG 或 WebP 照片。")
    source = Path(path)
    if source.is_symlink() or source.parent.resolve() != Path.cwd().resolve() / "asset":
        raise ValueError("不支持链接文件。")
    if not source.is_file() or source.stat().st_nlink != 1 or not 0 < source.stat().st_size <= 12 * 1024**2:
        raise ValueError("原图不可用，请重新选择小于 12 MiB 的照片。")
    with Image.open(source, formats=["JPEG", "PNG", "WEBP"]) as image:
        if image.width * image.height > 24_000_000 or getattr(image, "is_animated", False):
            raise ValueError("请选择不超过 2400 万像素的静态照片。")
        frame = ImageOps.fit(ImageOps.exif_transpose(image), size, Image.Resampling.LANCZOS)
        if "A" in frame.getbands() or "transparency" in frame.info:
            frame = frame.convert("RGBA")
            matte = Image.new("RGB", size, "white")
            matte.paste(frame, mask=frame.getchannel("A"))
            return matte
        return frame.convert("RGB")


def check(params):
    title = params["title"].strip()
    paper = params["paper"]
    palette = PALETTES.get(PAPER_NAMES.get(paper, paper))
    if not palette or not 1 <= len(title) <= 48 or not title.isprintable():
        raise ValueError("请选择相纸并填写 1 至 48 个字符的海报标题。")
    frames = json.loads(params["frames"])
    if not isinstance(frames, list) or not 1 <= len(frames) <= 3:
        raise ValueError("冲印需要 1 至 3 张照片。")
    start, end = (date.fromisoformat(params[k]) for k in ("start", "end"))
    for frame in frames:
        if not start <= date.fromisoformat(frame["date"]) <= end:
            raise ValueError("照片日期超出了旅程范围。")
        if not 1 <= len(frame["place"]) <= 60 or not frame["place"].isprintable():
            raise ValueError("请填写 1 至 60 个字符的地点名称。")
    n, cents = params["stops"], params["cents"]
    if type(n) is not int or not len(frames) <= n <= 1_000_000:
        raise ValueError("行程站数无效。")
    if cents is not None and (type(cents) is not int or not 0 <= cents <= n * 99_999_999):
        raise ValueError("合计金额无效。")
    return title, frames, palette


def draw_poster(params, title, frames, palette):
    paper, ink, accent = palette
    chinese = params["paper"] in PALETTES
    poster = Image.new("RGB", (1600, 2000), paper)
    draw = ImageDraw.Draw(poster)

    # A sunrise and the trip dates mark the top of each print.
    draw.pieslice((76, 45, 142, 111), 180, 360, fill=accent)
    for y in (86, 97):
        draw.line((76, y, 142, y), fill=ink, width=4)
    brand = "旅 行 冲 印 社    /    沿 途 手 记" if chinese else "T R A V E L   /   P R I N T S"
    label(draw, (172, 77), brand, 670, ink, 31, "title" if chinese else "mono")
    dates = params["start"].replace("-", ".") + "  —  " + params["end"].replace("-", ".")
    label(draw, (1524, 77), dates, 690, ink, 30, "mono", "r")
    draw.line((76, 128, 1524, 128), fill=ink, width=3)
    label(draw, (71, 233), title, 1430, ink, 116, "title")

    # Reflow the photo grid for a single shot, a pair or a triptych.
    bounds = [(76, 352, 1448, 1338 if len(frames) == 1 else 796)]
    if len(frames) == 2:
        bounds.append((76, 1248, 1448, 442))
    elif len(frames) == 3:
        bounds.extend([(76, 1248, 711, 442), (813, 1248, 711, 442)])
    for i, (frame, (x, y, w, h)) in enumerate(zip(frames, bounds), 1):
        poster.paste(picture(frame["photo"], (w, h)), (x, y))
        baseline = y + h + 38
        label(draw, (x, baseline), f"/ {i:02}", 92, accent, 32, "mono")
        label(draw, (x + 96, baseline), frame["place"], w - 245, ink, 32)
        label(draw, (x + w, baseline), frame["date"][5:].replace("-", "/"), 135, ink, 28, "mono", "r")

    draw.line((76, 1802, 1524, 1802), fill=ink, width=3)
    label(draw, (76, 1886), "旅 途 留 影" if chinese else "FIELD NOTES", 330, ink, 44,
          "title" if chinese else "mono")
    info = f"共 {params['stops']} 站" if chinese else f"{params['stops']:02} STOPS"
    if params["cents"] is not None:
        currency = "合计  ¥" if chinese else "CNY "
        info += f"   /   {currency}{params['cents'] / 100:,.2f}"
    label(draw, (1524, 1886), info, 860, ink, 36, "title" if chinese else "mono", "r")
    for index, color in enumerate((ink, accent, ink)):
        x = 444 + 33 * index
        draw.ellipse((x, 1875, x + 20, 1895), fill=color)
    return poster


def export(params):
    title, frames, palette = check(params)
    image = draw_poster(params, title, frames, palette)
    stream = BytesIO()
    image.save(stream, "JPEG", quality=93, subsampling=0, optimize=True)
    target = Path("asset", uuid4().hex + ".jpg")
    with target.open("xb") as output:
        output.write(stream.getbuffer())
    return {
        "path": target.as_posix(), "bytes": stream.tell(), "title": title,
        "paper": params["paper"], "frames": json.dumps(frames, ensure_ascii=False),
        "stops": params["stops"], "cents": params["cents"],
    }


if __name__ == "__main__":
    try:
        print(json.dumps(export(json.loads(sys.stdin.buffer.read().decode("utf-8")))))
    except (KeyError, TypeError, AttributeError, ValueError, OSError, Image.DecompressionBombError) as error:
        sys.stderr.write(str(error) if isinstance(error, ValueError) else "请检查输入和本地照片文件。")
        sys.exit(1)
