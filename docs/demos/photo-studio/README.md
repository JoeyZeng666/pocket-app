# 照片工作室

在本机居中裁剪照片，压缩成 JPEG，并在 SQLite 中记录每次导出。点选历史记录可对比原图和成片。

[观看裁剪过程](../../media/photo-studio.gif) · [页面定义](../../../examples/photo/app.oui) · [脚本源码](../../../examples/photo/Scripts/crop.py) · [通用协议](../../../skills/pocket-app/references/scripts.md)

![同一张海报的原图和 16 比 9 导出预览](../../media/photo-studio.png)

## 运行

准备好 Python 3.10+ 和 Pillow 10.1+。如果解释器不在 PATH 中，启动前把 `POCKET_PYTHON` 设为解释器的绝对路径。在构建过的仓库根目录运行

```sh
node dist/cli/main.js init apps/photo-studio --example photo
node dist/cli/main.js run apps/photo-studio --open
```

上传 JPG、PNG 或 WebP 静态图片，选择比例，输入 1 至 95 的整数，点击「裁剪并压缩」。原图上限为 12 MiB、2400 万像素。脚本按 EXIF 方向校正图像，居中裁剪，长边最多 2560 像素，不放大小图。透明区域填白。每次生成新的 `asset/*.jpg`，保留原文件。小图或已压缩的照片导出后可能更大。

点击预览可以下载 JPEG。首次运行时检查入口源码，确认信任脚本和依赖后再允许执行。所有处理都在本机完成。

## 单独测试脚本

把一张图片复制到应用的 `asset/sample.png`，将下面的 JSON 以 UTF-8 保存为仓库根目录的 `params.json`。

```json
{ "image": "asset/sample.png", "ratio": "4:3", "quality": "85" }
```

运行 `node dist/cli/main.js script apps/photo-studio crop --file params.json --json` 查看输出路径、尺寸与字节数。单独运行脚本只生成文件，界面按钮还会将结果写入导出记录。
