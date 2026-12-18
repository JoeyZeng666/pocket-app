# PocketApp

PocketApp 是从我之前的一个项目里重新复现出来的一个模块。
当时需求是用户希望可以在desktop 上创建属于自己的应用需要满足几个要求
1. 纯小白可以稳定生成，速度越快越好
2. 国产模型可以搞定
3. 可以增删改查，可以执行一些简单的业务逻辑，不仅仅是一个静态页面
4. 用一套稳定的 ui 风格


## 思路

一般来说，前端调接口，Controller 接收请求，再交给业务层写入数据库。在这种小应用里，一条 `INSERT` 就够了。

所以我把 SQL 直接写在 [OpenUI](https://github.com/thesysdev/openui) 的页面文件 `app.oui` 里。`Query` 负责查，`Mutation` 负责写。按钮触发操作，PocketApp 在本机绑定参数，交给 SQLite 执行。像把照片合成视频这样的事，按钮可以通过同一个入口调用脚本。

![常见写法经过 Controller 和业务层。PocketApp 由 app.oui 直接声明 SQL 和脚本操作。](docs/architecture.svg)

一个应用就是一个文件夹。停掉服务，复制整个目录，页面、数据库、附件和脚本就一起带走了。新电脑上需要装好 PocketApp 和脚本用到的依赖。

## 健康打卡

https://github.com/user-attachments/assets/031b148a-39a9-4aa3-b5e5-117961de7408

## 在本机启动

安装 Node.js 24.14 或更高版本，在仓库根目录运行

```sh
npm ci
npm start
```

浏览器打开后，点「健康打卡」，按回车。这个[示例](examples/health/)在本地构建，不需要模型密钥。生成视频需要 Python 3.10+，先运行 `python -m pip install "Pillow>=10.1" imageio-ffmpeg`。

工作台把应用保存在 `~/.pocket-app/apps/`。要在浏览器里自由对话，可以配置 Pi，接入兼容 OpenAI 的模型服务。

## 用自己的 Agent

可以把这句话发给本机的 Codex 或 Claude Code

> 克隆 https://github.com/JoeyZeng666/pocket-app ，读 `skills/pocket-app/SKILL.md`。用 health 给我做一个空的健康打卡应用，先问我存在哪里。用 Chrome 测完记录、打卡、导出日历和生成视频，最后只打开我的应用。

Agent 可以[直接调用命令行](AGENTS.md)。`start` 在后台启动应用，`status` 查看地址，`stop` 停止服务。Pi 只用在工作台的对话示例里。
