"""Turn the saved photos, dates and weights into a local H.264 movie."""
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path
from uuid import uuid4

try:
    from PIL import Image, ImageDraw, ImageFont, ImageOps
except ImportError:
    sys.exit("请先安装视频依赖：python -m pip install Pillow imageio-ffmpeg")

ASSETS = Path("asset")
SIZE = (1152, 720)
INK = "#103d34"
MINT = "#cafd9e"
WHITE = "#f8fff7"


def encoder():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except (ImportError, RuntimeError):
        # Resolve from absolute PATH entries, never the app working directory.
        for folder in os.get_exec_path():
            if os.path.isabs(folder):
                binary = shutil.which(str(Path(folder) / "ffmpeg"))
                if binary:
                    return binary
    raise ValueError("请安装视频编码器：python -m pip install imageio-ffmpeg")


def read_frames(data):
    rows = data.get("frames") if isinstance(data, dict) else None
    if not isinstance(rows, list) or not rows:
        raise ValueError("请先保存至少一张状态照片。")
    if ASSETS.is_symlink() or ASSETS.resolve() != Path.cwd().resolve() / ASSETS:
        raise ValueError("请使用应用自己的附件目录。")
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("记录格式无效。")
        name = row.get("photo")
        if not isinstance(name, str) or not re.fullmatch(r"asset/[\w-]+\.(png|jpe?g|webp)", name, re.I):
            raise ValueError("请使用附件中的 JPG、PNG 或 WebP 照片。")
        path = Path(name)
        if (path.is_symlink() or not path.is_file() or path.stat().st_nlink != 1
                or path.stat().st_size > 12 * 1024 * 1024):
            raise ValueError("有一张状态照片无法读取，请检查记录和附件。")
        weight = row.get("weight")
        if type(weight) not in (int, float) or not 0 < weight < 1000:
            raise ValueError("请检查体重数值。")
        try:
            if date.fromisoformat(row["day"]).isoformat() != row["day"]:
                raise ValueError
        except (KeyError, TypeError, ValueError):
            raise ValueError("请检查记录日期。") from None
    return sorted(rows, key=lambda row: row["day"])


def chart(rows):
    weights = [row["weight"] for row in rows]
    low, high = min(weights), max(weights)
    middle = (low + high) / 2
    return [
        (632 + 432 * i / max(1, len(rows) - 1),
         496 - 112 * (weight - middle) / max(high - low, 0.1))
        for i, weight in enumerate(weights)
    ]


def slide(row, index, points):
    with Image.open(row["photo"], formats=("JPEG", "PNG", "WEBP")) as source:
        if source.width * source.height > 40_000_000:
            raise ValueError("照片分辨率过高，请缩小到 4000 万像素以内。")
        image = ImageOps.exif_transpose(source).convert("RGBA")
        image.thumbnail((544, 680), Image.Resampling.LANCZOS)
        page = Image.new("RGB", SIZE, INK)
        page.paste(image, (292 - image.width // 2, 360 - image.height // 2), image)

    draw = ImageDraw.Draw(page)

    def caption(x, y, text, size, fill=WHITE):
        draw.text((x, y), text, font=ImageFont.load_default(size=size), fill=fill)

    caption(628, 89, row["day"].replace("-", "  /  "), 34, MINT)
    weight = f"{row['weight']:g}"
    font = ImageFont.load_default(size=128)
    width = draw.textlength(weight, font=font)
    if width > 372:
        font = ImageFont.load_default(size=int(128 * 372 / width))
    draw.text((623, 316), weight, font=font, fill=WHITE, anchor="ls")
    caption(648 + draw.textlength(weight, font=font), 274, "kg", 44, MINT)
    for y in (428, 496, 564):
        draw.line((632, y, 1064, y), fill="#34594f", width=2)
    if index:
        draw.line(points[:index + 1], fill=MINT, width=6, joint="curve")
    x, y = points[index]
    draw.ellipse((x - 12, y - 12, x + 12, y + 12), fill=MINT, outline=INK, width=4)
    caption(632, 613, f"{index + 1:02d}   /   {len(points):02d}", 25)
    return page


def make_video(rows, destination):
    # Short galleries dissolve between shots. Longer histories send one frame per
    # record so encoder work and memory stay bounded without dropping photos.
    fps = 12 if len(rows) <= 16 else 1
    args = [encoder(), "-nostdin", "-loglevel", "error", "-f", "rawvideo",
            "-pix_fmt", "rgb24", "-s", f"{SIZE[0]}x{SIZE[1]}", "-framerate", str(fps),
            "-i", "pipe:0", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-threads", "2", "-preset", "veryfast", "-crf", "20",
            "-movflags", "+faststart", "-f", "mp4", "-n", str(destination)]
    points = chart(rows)
    with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL) as process:
        previous = None
        try:
            for index, row in enumerate(rows):
                page = slide(row, index, points)
                blend = 4 if previous is not None and fps > 1 else 0
                for step in range(blend):
                    transition = Image.blend(previous, page, (step + 1) / (blend + 1))
                    process.stdin.write(transition.tobytes())
                still = page.tobytes()
                for _ in range((2 * fps if fps > 1 else 1) - blend):
                    process.stdin.write(still)
                previous = page
        finally:
            process.stdin.close()
        if process.wait() or destination.stat().st_size > 256 * 1024 * 1024:
            raise ValueError("视频未生成，请检查编码器和磁盘空间。")


def main():
    rows = read_frames(json.load(sys.stdin))
    target = ASSETS / f"progress-{uuid4().hex}.mp4"
    temp = target.with_suffix(".tmp")
    try:
        make_video(rows, temp)
        temp.rename(target)
    finally:
        temp.unlink(missing_ok=True)
    print(json.dumps({"path": target.as_posix(), "photos": len(rows)}))


if __name__ == "__main__":
    try:
        main()
    except ValueError as error:
        sys.exit(str(error))
    except (OSError, Image.DecompressionBombError):
        sys.exit("生成失败，请检查照片是否完整、编码器是否可用。")
