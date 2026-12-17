# PocketApp

用一个文件夹装下一个本地应用。页面和按钮写在 `app.oui`，数据存进 SQLite，照片和文档放在 `asset/`。按钮也能调用你写的 Python 或 Node.js 脚本。

[在本机启动](#在本机启动) · [让 Agent 帮你做应用](#让-agent-帮你做应用) · [跟着视频做一遍](#跟着视频做应用)

## 旅行冲印社

**1 分 30 秒 · 本地回放**　从空白页做一个旅行相册。上传照片，记下每一站的花费，再加个按钮，把照片和总额印到[一张海报](docs/media/travel-poster.jpg)上。

https://github.com/user-attachments/assets/ef500c3d-b51a-4367-ab59-ae7f14ed5015

**更多视频**　[票据记账本](#票据记账本) · [照片工作室](#照片工作室) · [猫猫电影节](#猫猫电影节)

## 在本机启动

安装 Node.js 24.14 或更高版本。下载或克隆仓库，在项目根目录运行

```sh
npm ci
npm start
```

浏览器会打开[工作台](docs/media/travel.png)。如果没有自动打开，复制终端里的本机网址。按 Ctrl+C 停止服务。以后在同一目录运行 `npm start` 即可。

空工作区默认打开「旅行冲印社」。点右上角的[「模板」](docs/media/picker.png)，还可以切换到记账本、照片工作室、任务清单、库存台账、客户跟进、笔记和相册。第一次打开会创建本地副本，再打开时保留修改。要从空数据开始，点左上角的「+」，取消「带上示例记录和附件」。

普通应用不需要模型密钥。要在左侧对话改页面，点「配置 Pi」，填写兼容 OpenAI Chat Completions 的接口地址、模型名和密钥。生成时可以看工具调用和右侧预览，校验通过后才能操作新页面。

## 让 Agent 帮你做应用

把仓库地址和下面这段话一起发给能读写文件、运行命令的 Agent。

> 读这个仓库的 AGENTS.md 和 skills/pocket-app/SKILL.md。用 PocketApp 给我做一个中文报销本，放在 apps/baoxiao。从空的 expense 模板开始。每笔能上传票据，增加「待报销」和「已报销」两种状态，按月汇总待报销金额。用两条同名记录验证只改了选中的那一条。刷新后检查金额和附件，告诉我怎么打开应用。

第一次在源码仓库里使用命令行，先运行 `npm ci` 和 `npm run build`。启动过工作台就可以跳过这一步。

Codex 和 Claude Code 也可以把 Skill 装进另一个已有项目。把 `../my-project` 换成目标目录，按使用的工具选一条命令。

```sh
node dist/cli/main.js skill codex ../my-project
node dist/cli/main.js skill claude ../my-project
```

安装会带上运行工具和模板。其他 Agent 可以直接读 [SKILL.md](skills/pocket-app/SKILL.md) 并调用同一个 CLI。如果聊天工具不能运行本地命令，让它给出完整的页面和建表 SQL，再在本机应用这两个文件。[Agent 操作说明](docs/agents.md)写了怎样读取旧表、提交修改和检查结果。

## 单独打开一个应用

下面的命令会新建一本没有示例记录的记账本。已有应用只需要最后一行，把目录换成自己的应用目录。

```sh
node dist/cli/main.js init apps/ledger --example expense --empty
node dist/cli/main.js check apps/ledger --json
node dist/cli/main.js run apps/ledger --open
```

用 `node dist/cli/main.js studio apps/ledger --open` 可以继续编辑。在工作台里新建的应用默认保存在 `~/.pocket-app/apps/`。停止服务后复制整个应用目录，就能在另一台装有 PocketApp 的电脑上打开。

```text
ledger/
├── app.oui       页面、事件和 SQL
├── app.sqlite    表和记录
├── asset/        附件
└── Scripts/      可选的脚本入口
```

[示例目录](examples/)里每个模板都有一份页面和一份 `seed.sql`。创建应用时才会生成自己的数据库。

## 一个能保存的页面

下面是最小的笔记本。把第一段保存为 `schema.sql`，第二段保存为 `draft.oui`。页面使用 [OpenUI Lang](https://github.com/thesysdev/openui)。`Query` 查询数据，`Mutation` 写入数据，`:body` 绑定输入值。点击「保存」后重新查询列表。

```sql
CREATE TABLE IF NOT EXISTS notes(
  id INTEGER PRIMARY KEY,
  body TEXT NOT NULL CHECK(length(trim(body)) > 0)
);
```

```oui
root = App([editor, saveButton, list], "笔记本")
$body = ""
editor = Input("笔记", $body)
saveButton = Button("保存", Action([@Run(add), @Run(notes), @Reset($body)]))
list = Table(notes.rows)
notes = Query("SELECT body AS 笔记 FROM notes ORDER BY id DESC", {}, {rows:[]})
add = Mutation("INSERT INTO notes(body) VALUES (trim(:body))", {body:$body})
```

```sh
node dist/cli/main.js init apps/notebook
node dist/cli/main.js apply apps/notebook --source draft.oui --file schema.sql
node dist/cli/main.js run apps/notebook --open
```

## 用按钮运行脚本

「脚本」页签可以查看源码和入参。以[照片工作室](docs/demos/photo-studio/README.md)为例，按钮把照片路径、比例和质量传给 `Scripts/crop.py`。脚本从标准输入读取 JSON，在 `asset/` 写入新图片，再把路径和尺寸以 JSON 返回给页面。

脚本使用当前用户的系统权限，运行前请检查源码和依赖。[旅行海报](docs/demos/travel/README.md)和照片裁剪需要 Python 3.10+ 和 Pillow 10.1+，中文海报还需要中文字体。复制应用时，解释器和依赖需要在目标电脑上另行准备。

## 跟着视频做应用

四段录屏都用本地回放。助手按预写步骤生成页面，不调用模型。上传的文件、SQLite 记录和脚本输出都保存在临时应用里。

想自己试，先在项目根目录运行 `npm ci` 和 `npm run build`，再选一条命令。打开终端里显示的本机网址，点「发送」。要保留成果，停止服务后复制终端列出的应用目录。

| 视频 | 本地回放 | 操作步骤和源码 |
| --- | --- | --- |
| [旅行冲印社](#旅行冲印社) | `npm run demo:travel` | [制作旅行海报](docs/demos/travel/README.md) |
| [票据记账本](#票据记账本) | `npm run demo:expense` | [给账本加预算](docs/demos/expense/README.md) |
| [照片工作室](#照片工作室) | `npm run demo:photo` | [接入裁剪脚本](docs/demos/photo-studio/README.md) |
| [猫猫电影节](#猫猫电影节) | `npm run demo:festival` | [给投票加一轮比赛](docs/demos/cat-festival/README.md) |

### 票据记账本

**54 秒**　上传两张小票，记下两笔支出。给账本加上月度预算，刷新后核对余额和原来的小票。

https://github.com/user-attachments/assets/7e86716e-7267-4ed5-97f4-50b32ae9749d

### 照片工作室

**49 秒**　给现成的 Python 脚本做个操作面板。上传一张照片，分别裁成 16:9 和 1:1，再对比原图和成片。

https://github.com/user-attachments/assets/92c0ce4b-ad3d-4f70-a198-9fc235ed88a7

### 猫猫电影节

**40 秒**　汤圆和柚子首轮平票。给投票应用加一轮比赛，保留首轮票数和海报。

https://github.com/user-attachments/assets/6fea9d38-81f2-4adf-8c13-bda66bd6337a

---

[组件手册](skills/pocket-app/references/components.md) · [脚本协议](skills/pocket-app/references/scripts.md) · [架构](docs/architecture.md) · [测试](docs/testing.md) · [安全说明](SECURITY.md) · [贡献指南](CONTRIBUTING.md) · [MIT 许可](LICENSE)
