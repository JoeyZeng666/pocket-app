# 照片工作室

用 49 秒看一个现成的 Python 脚本怎样接上界面。上传一张图，分别裁成 16:9 和 1:1，刷新后还能对比原图和成片。

https://github.com/user-attachments/assets/92c0ce4b-ad3d-4f70-a198-9fc235ed88a7

[操作动图](../../media/photo-studio.gif) · [成片对比截图](../../media/photo-studio.png) · [页面定义](../../../examples/photo/app.oui) · [脚本源码](../../../examples/photo/Scripts/crop.py) · [脚本协议](../../../skills/pocket-app/references/scripts.md)

## 跟着视频做

先在仓库根目录运行 `npm ci` 和 `npm run build`。裁剪需要 Python 3.10+ 和 Pillow 10.1+。如果解释器不在 PATH 中，启动前把 `POCKET_PYTHON` 设为解释器的绝对路径。

```sh
npm run demo:photo
```

打开终端里的网址，点「发送」。[本地回放](../build.mjs)会把 `crop.py` 放进一个空白应用，按预写步骤生成表单和导出记录表，不调用模型。

1. **00:17**　在「脚本」里查看 `@Run(crop)`。三个参数分别是原图路径、裁剪比例和 JPEG 质量。
2. **00:26**　回到预览，上传[月球来信](../cat-festival/posters/moon.png)，选 16:9，质量设为 85。检查代码和依赖后，点「允许运行」。
3. **00:36**　保留原图，改成 1:1 和 70，再导出一次。刷新后点导出记录里的 16:9 版本，对比原图和横版成片。

## 直接打开成品

在构建过的仓库根目录运行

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
