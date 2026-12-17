# 旅行冲印社

用一趟镰仓旅行试试本地应用。电车、绣球、日落和汽水是为演示生成的合成照片，地点和金额都可替换。

![从三站行程到一张可下载的中文海报](../../media/travel.gif)

## 试一次冲印

工作台右上角点 **模板 → 旅行冲印社**。空工作区会直接打开它。运行页面和记录行程无需模型密钥。生成海报需要 Python 3.10+、Pillow 10.1+ 和中文字体。脚本会查找微软雅黑、苹方或 Noto Sans CJK。也可以把 [Noto Sans SC 的常规字体](https://github.com/notofonts/noto-cjk/tree/main/Sans/SubsetOTF/SC) 保存为应用里的 `Scripts/NotoSansSC-Regular.otf`。随应用分发字体时请附上字体许可证。如果解释器不在 PATH，启动前将 `POCKET_PYTHON` 设为绝对路径。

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

## 从空白数据开始

```sh
node dist/cli/main.js init my-trip --example travel --empty
node dist/cli/main.js studio my-trip --open
```

运行 `npm run test:photo` 可以在浏览器中验证成片、下载内容、历史版本和原图。
