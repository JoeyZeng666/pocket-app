"""Center-crop one local asset and export a new JPEG."""

import io
import json
from pathlib import Path
import re
import sys
from uuid import uuid4

from PIL import Image, ImageOps

RATIOS = {"1:1": (1, 1), "4:3": (4, 3), "3:2": (3, 2), "16:9": (16, 9), "9:16": (9, 16)}
MAX_BYTES = 12 * 1024 * 1024
MAX_PIXELS = 24_000_000
MAX_EDGE = 2560


def source_path(image):
    if not isinstance(image, str) or not re.fullmatch(
        r"asset/[\w-][\w .-]{0,159}\.(?i:png|jpe?g|webp)", image
    ):
        raise ValueError("请选择 asset 文件夹中的 JPG、PNG 或 WebP 图片。")

    source = Path(image)
    if source.parent.resolve() != Path.cwd().resolve() / "asset" or source.is_symlink():
        raise ValueError("不支持链接文件。")
    if not source.is_file() or source.stat().st_nlink != 1:
        raise ValueError("图片不存在或有多个硬链接。")
    if not 0 < source.stat().st_size <= MAX_BYTES:
        raise ValueError("图片不存在、为空或超过 12 MiB。")
    return source


def render(source, ratio, quality):
    with Image.open(source, formats=["JPEG", "PNG", "WEBP"]) as photo:
        if photo.width * photo.height > MAX_PIXELS or getattr(photo, "is_animated", False):
            raise ValueError("请使用不超过 2400 万像素的静态图片。")
        photo = ImageOps.exif_transpose(photo)
        x, y = RATIOS[ratio]
        # Integer multiples keep the exact aspect ratio, even for odd sizes.
        scale = min(photo.width // x, photo.height // y)
        if scale == 0:
            raise ValueError("原图太小，请更换图片或裁剪比例。")
        w, h = x * scale, y * scale
        left, top = (photo.width - w) // 2, (photo.height - h) // 2
        frame = photo.crop((left, top, left + w, top + h))
        if "A" in frame.getbands() or "transparency" in frame.info:
            layer = frame.convert("RGBA")
            frame = Image.new("RGB", layer.size, "white")
            frame.paste(layer, mask=layer.getchannel("A"))
        else:
            frame = frame.convert("RGB")

    limit = MAX_EDGE // max(x, y)
    if scale > limit:
        frame = frame.resize((x * limit, y * limit), Image.Resampling.LANCZOS)
    frame.info.clear()
    output = io.BytesIO()
    frame.save(output, format="JPEG", quality=quality, optimize=True)
    if output.tell() > MAX_BYTES:
        raise ValueError("导出文件超过 12 MiB，请降低 JPEG 质量。")
    return frame.size, output.getvalue()


def export(params):
    if not isinstance(params, dict):
        raise ValueError("参数必须是 JSON 对象。")
    image = params.get("image")
    source = source_path(image)
    ratio = params.get("ratio")
    if not isinstance(ratio, str) or ratio not in RATIOS:
        raise ValueError("请选择支持的裁剪比例。")
    quality = str(params.get("quality"))
    if not re.fullmatch(r"[1-9][0-9]?", quality) or int(quality) > 95:
        raise ValueError("JPEG 质量须为 1 至 95 的整数。")
    quality = int(quality)
    (width, height), data = render(source, ratio, quality)
    target = source.parent / f"{uuid4().hex}.jpg"
    with target.open("xb") as file:
        file.write(data)
    return {
        "path": target.as_posix(),
        "image": image,
        "ratio": ratio,
        "quality": quality,
        "width": width,
        "height": height,
        "bytes": len(data),
        "size": f"{len(data) / 1024:.1f} KB",
    }


if __name__ == "__main__":
    try:
        result = export(json.loads(sys.stdin.buffer.read().decode("utf-8")))
    except (ValueError, OSError, Image.DecompressionBombError) as error:
        message = str(error) if isinstance(error, ValueError) else "无法处理图片，请检查图片和文件权限。"
        sys.stderr.buffer.write((message + "\n").encode("utf-8"))
        sys.exit(1)
    print(json.dumps(result))
