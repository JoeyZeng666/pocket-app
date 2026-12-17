# 猫猫电影节 · Golden Paw

五张选票，汤圆和柚子各拿到两票。用 40 秒看怎样给投票应用加一轮比赛，首轮票数和海报都保留。

https://github.com/user-attachments/assets/6fea9d38-81f2-4adf-8c13-bda66bd6337a

[操作动图](../../media/cat-festival.gif) · [加赛截图](../../media/cat-festival.png) · [首轮页面](first.oui) · [加赛页面](runoff.oui) · [新增的两张表](runoff.sql)

## 试试加赛

在仓库根目录运行一次 `npm ci` 和 `npm run build`，然后运行

```sh
npm run demo:festival
```

打开终端里的本机网址，点击「发送」。**00:11** 展开左侧的 `inspect_table`，查看首轮选票表的字段。右侧同步显示新页面，生成期间不能投票。每次启动都会创建独立的临时应用。[本地回放脚本](play.mjs)按预写的步骤运行，不调用模型。

![工具调用详情与只读预览](../../media/tool-call.png)

**00:18** 点「开启加赛」，依次投给汤圆、柚子、汤圆。汤圆以 2 比 1 拿到金爪奖。**00:30** 打开「数据库」，查看 `ballots` 里的五张首轮票和 `encore` 里的三张加赛票。要保留应用，按 Ctrl+C 停止服务，然后复制终端里列出的应用目录。
