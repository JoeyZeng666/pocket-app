# 旅行冲印社

这段 90 秒的录屏从空白页开始。先做相册，存下三站行程，再加一个能生成海报的按钮。四张照片都是演示用的合成图。

https://github.com/user-attachments/assets/ef500c3d-b51a-4367-ab59-ae7f14ed5015

[看操作动图](../../media/travel.gif) · [下载成片](../../media/travel-poster.jpg) · [第一版页面](first.oui) · [加了海报的页面](../../../examples/travel/app.oui)

## 跟着视频从空白页做

记录行程只需要启动工作台。生成海报还需要 Python 3.10+、Pillow 10.1+ 和中文字体。如果解释器不在 PATH 中，启动前把 `POCKET_PYTHON` 设为解释器的绝对路径。

在仓库根目录运行一次 `npm ci` 和 `npm run build`，然后运行

```sh
npm run demo:travel
```

打开终端里的本机网址。[本地回放](../build.mjs)会把示例脚本放进新应用的 `Scripts/`，按预写步骤生成页面，不调用模型。每次启动都会创建独立的临时应用。

1. **00:03**　发送已经填好的需求。等页面保存后，依次添加下表的前三站。**00:26** 在「数据库」里查看 `stops`，三站合计 142.50 元。
2. **00:37**　回到对话，发送「冲印」。展开 `inspect_table` 看已有字段。新页面会保留行程，增加分类账单、海报和冲印记录。
3. **00:54**　在「脚本」中核对 `@Run(compose)` 的入参。添加第四站后，打开「旅程账单」，核对总额 170.90 元。
4. **01:11**　标题改成「汽水味的夏天」，选「深海蓝」和「印上花费」。确认脚本可信后，生成并下载海报。

| 地点 | 日期 | 类别 | 花费（元） | 示例照片 |
| --- | --- | --- | ---: | --- |
| 江之电 · 镰仓高校前 | 2026-06-14 | 交通 | 32.00 | [电车](../../../examples/travel/asset/train.jpg) |
| 长谷寺 · 绣球小径 | 2026-06-15 | 门票 | 24.00 | [绣球](../../../examples/travel/asset/flowers.jpg) |
| 七里滨 · 落日海岸 | 2026-06-16 | 餐饮 | 86.50 | [日落](../../../examples/travel/asset/shore.jpg) |
| 江之岛 · 海盐汽水 | 2026-06-17 | 餐饮 | 28.40 | [汽水](soda.jpg) |

## 直接使用现成模板

在工作台右上角点 **模板 → 旅行冲印社**。空工作区会直接打开它。带示例数据的模板已经有了前三站，可以直接试试两种相纸。

1. 点一张照片作为封面。修改标题，选择「海盐白」，保留「隐藏花费」。点 **生成旅行海报**，审查本地代码和依赖后再授权。点成片查看大图，或直接下载 JPEG。
2. 点 **新增一站**。上传[海边汽水](soda.jpg)，填入「江之岛 · 海盐汽水」、2026-06-17、餐饮、28.40。保存后在「旅程账单」里看总额从 ¥142.50 变成 ¥170.90。
3. 回到胶卷，选择「深海蓝」和「印上花费」，标题填「汽水味的夏天」。再次冲印，得到[这一版海报](../../media/travel-poster.jpg)。成片使用封面和最近添加的另外两张照片，金额涵盖全部行程。
4. 刷新后点 **冲印记录**。两个版本都能打开。在 **附件** 中能找到四张原图和两张成片。在 **数据库** 中运行下方查询，核对每一版的相纸、站数和是否显示总额。

```sql
SELECT title AS 标题, paper AS 相纸, stops AS 站数,
       CASE WHEN cents IS NULL THEN '已隐藏'
            ELSE printf('¥%.2f', cents / 100.0) END AS 花费,
       path AS 成片
FROM prints ORDER BY id DESC;
```

## 页面如何调用本机脚本

[页面源码](../../../examples/travel/app.oui)在按钮动作里先刷新 `layout`，用一条查询取得同一时刻的日期、花费和照片清单。`compose` 把这份数据传给 [Scripts/poster.py](../../../examples/travel/Scripts/poster.py)。脚本按照片数量排版，保存一个新文件，返回相对路径、字节数和这次冲印用到的行程信息。`archive` 把结果插入 `prints`，再刷新冲印记录。首次运行前可以在工作台的 **脚本** 页签查看源码、入参和对应的 `@Run` 名称。

![只读脚本页显示 Python 入口、校验摘要和按钮传入的参数](../../media/scripts.png)

脚本按当前用户权限运行。请只运行可信代码。生成的海报不带原照片的 EXIF 数据。隐藏花费只影响该版海报，原始账目和照片仍在应用文件夹里。分享给朋友时可以只发送导出的 JPEG。

如果海报缺少中文字体，先检查系统是否安装了微软雅黑、苹方或 Noto Sans CJK。也可以把 [Noto Sans SC 的常规字体](https://github.com/notofonts/noto-cjk/tree/main/Sans/SubsetOTF/SC) 保存为应用里的 `Scripts/NotoSansSC-Regular.otf`。随应用分发字体时请附上字体许可证。

## 从空白数据开始

```sh
node dist/cli/main.js init my-trip --example travel --empty
node dist/cli/main.js studio my-trip --open
```

运行 `npm run test:photo` 可以在浏览器中验证成片、下载内容、历史版本和原图。
