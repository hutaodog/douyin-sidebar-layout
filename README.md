# 抖音电脑版侧栏布局

把抖音电脑版窗口顶端的「充钻石、壁纸、通知、消息、投稿」、用户头像及「置顶、最小化、最大化/还原、关闭」移到左侧导航；增加一个按钮，在完整侧栏和仅图标侧栏之间切换。保留原客户端节点、点击事件和菜单，不复制或重新挂载 React 组件。

## 当前版本：1.2.0

- 快捷入口采用 **16px 文字、24px 图标、40px 行高**，与原生导航对齐；保留消息数量和红点，修复透明滚动层拦截鼠标的问题。
- 充值、壁纸可在页面延迟挂载后继续发现；四个原生窗口按钮放在左下角，收起时排成两列，保留原来的事件节点。
- 收起时导航栏与内容占位一起缩到 **72px**，展开恢复原来的 **160px**；收起后隐藏完整 Logo，底部三个设置/帮助入口竖排，避免裁切。
- 使用无第三方依赖的临界阻尼弹簧统一驱动导航、内容、入口和开关，支持动画中反向；遵守系统「减少动态效果」设置，卸载时取消动画和监听。
- 小窗口中的快捷入口可独立滚动；投稿和头像等弹层跟随左侧入口，补偿原生菜单内部偏移，并限制头像菜单高度。

## 一键安装

1. 优先下载 GitHub Releases 中的 `douyin-sidebar-layout-v1.2.0.zip`，解压到一个本地文件夹；也可在仓库主页点 **Code → Download ZIP**。
2. 完全退出抖音后，双击 `Install.cmd`。
3. 安装脚本会自动寻找正在使用的抖音版本；如检测到目标版本在运行，会按完整路径检查进程后重启该版本。
4. 打开抖音，确认左侧导航下方出现这些入口；单击导航栏顶部按钮，可以折叠/展开导航栏。

安装只改所选版本的 `resources\app.asar.unpacked\preload.js`，不解包或重建官方 `app.asar`，也不读写登录账号、浏览记录或视频文件。安装前原文件及哈希保存在同目录的 `.douyin-sidebar-layout-backups` 中。卸载不会用旧备份覆盖整个文件；它只删除标有本项目独立标记的代码块，因此会保留其它补丁及安装后的其它修改。

> **提示：** 抖音升级版本后，如果界面又恢复原样，先双击 `Status.cmd` 检查状态；确认新版本路径后再运行 `Install.cmd`。不同抖音版本的导航结构可能变化；目前实机选择器核对和目标客户端测试针对 **Windows 抖音 8.8.0**。本工具只在 `www.douyin.com` 页面运行，其他页面不改动。

## 卸载与高级选项

- 双击 `Uninstall.cmd`：只移除本补丁，下次启动恢复官方布局。
- 双击 `Status.cmd`：只读查看当前补丁状态。
- CMD 入口只提供双击安装/卸载/状态操作，**不会传递调用 CMD 的附加参数**。
- 指定安装位置或禁止重启时，请从 PowerShell 在项目目录运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Action Status
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Action Install -InstallPath 'D:\软件\抖音\douyin\8.8.0'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Action Uninstall -NoRestart
```

`-InstallPath` 可指定抖音父目录、版本目录、`douyin.exe`、`preload.js` 或版本目录内托盘程序。若运行中的应用处于特殊状态，也可以显式指定 `-InstallPath`。`-NoRestart` 遇到正在运行的目标程序会拒绝修改；关闭程序后可重新运行。

## 验证

安装器回归测试不依赖 Pester、Node.js 或 Python，所有文件修改均在一次性临时模拟安装目录中，并隔离进程操作：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tests\installer.Tests.ps1
```

Renderer 补丁使用 Node.js 内置语法/CJS检查，无第三方依赖：

```powershell
node --check .\src\sidebar.js
node -e "const install=require('./src/sidebar.js'); if(typeof install!=='function') process.exit(1)"
node .\tests\sidebar.smoke.js
node .\tests\spring.smoke.js
```

已核对的 8.8.0 页面导航标识包括「精选、推荐、AI抖音、关注、朋友、我的、直播、放映厅、短剧、小游戏」对应的应用 DOM 路由项；运行时会等待页面 DOM，并观察应用后续挂载/导航变化。若官方改版导致结构不能识别，脚本不会改整页内容，也可用 `Uninstall.cmd` 随时卸载。

2026-12-02 在 Windows 抖音 8.8.0 上核对了冷启动后的六个快捷入口与四个窗口控制节点，检查了展开/收起窗口截图和页面命中目标。连续反向的 65 帧采样中，导航宽度、内容区左边界及快捷入口区域宽度一致（测量误差 0px），最终收起为 **72px**。页面 `mouseover` 事件委托能打开原生投稿菜单，展开/收起时均在入口右侧约 **8px**；头像菜单在可视窗口内滚动。物理鼠标验收曾受前台全屏程序干扰，因此不把程序化事件测试等同于完整的人工鼠标验收；未执行投稿、付款或发送消息。

## 兼容性与安全边界

- 仅适用于 Windows 抖音桌面版和 Windows PowerShell 5.1 及以上；不面向抖音网页版/手机 App。
- 安装器按明确路径识别版本；默认优先当前运行的 renderer 版本或安装器当前版本标记，不递归扫描整盘。
- 停止与重启进程前会再次核验可执行程序路径；不会按进程名盲杀。
- 安装器在旁边保留原文件哈希和备份，执行原子替换并校验；发现文件并发变化时会中止。
- 不提供管理员提权、不改启动项或系统代理、不发送网络请求。
- 抖音官方升级程序可能重建 preload 文件而移除此补丁，届时按上面步骤重新安装即可。

## 发布文件边界

工作区中的 `.local/`（含 `.local/probe-hook.js`）及 `scripts/cdp.mjs` 仅用于开发期页面诊断，已从 Git 跟踪排除，不属于安装器，也不应放进给用户的发布压缩包。发布 ZIP 只应包含以下白名单：

- `Install.cmd`、`Uninstall.cmd`、`Status.cmd`
- `install.ps1`
- `src/sidebar.js`
- `README.md`、`LICENSE`
- 可选的 `tests/installer.Tests.ps1`、`tests/sidebar.smoke.js`、`tests/spring.smoke.js`（仅供维护者回归测试）

不要把整个工作目录直接压缩发布；诊断输出可能包含本机路径、页面内容或设备相关信息。

## License

[MIT](LICENSE)。本项目与抖音官方无关联，也不包含抖音客户端文件。
