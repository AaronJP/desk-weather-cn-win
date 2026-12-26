# 桌面天气挂件 · Windows 版（Tauri）

由 Linux Cinnamon 版 `desk-weather-cn@AaronJP`（v1.2.1）移植而来。核心源码 `weather.js / astro.js / icons.js / lang.js / cities_cn.js` 复用，仅重绘界面并加上 Windows 窗口能力（无边框透明置底、拖动、双击展开、右键设置、开机自启、记住位置）。

**开发者：AaronJP**（设置面板底部「关于 DeskWeatherCN」链接可查看完整项目、上游与授权信息；Windows 安装包元数据中的发布者同为 AaronJP）。

- Windows 版仓库：<https://github.com/AaronJP/desk-weather-cn-win>
- Linux 原项目：<https://github.com/AaronJP/desk-weather-cn>
- 改编自：<https://github.com/yfl25565/desk-widgets/tree/main/cinnamon/weather>（原作者 yfl25565，Linux Cinnamon 版）
- 开源授权：**MIT License**（见 `LICENSE`）

默认通过网络 IP 自动定位、坐标栏留空无提示但不限制填写；填写有效「纬度, 经度」后**始终优先按坐标显示**，与「无坐标时自动用网络定位」开关无关；清空坐标保存即可回到网络自动定位。

支持数据源：**中国天气网（默认）/ Open-Meteo（数据最全）/ MSN 天气**；按坐标取数，内置 3240 个中国天气网站点。

## 界面预览

**收起状态** — 常驻桌面的天气卡片，显示当前天气与 5 日概览：

![收起状态](docs/screenshots/collapsed.png)

**双击展开** — 24 小时温度/降雨曲线、7 日预报，以及日出日落、月相农历等详细资料：

![展开状态](docs/screenshots/expanded.png)

**右键设置** — 坐标、数据源、无坐标时网络定位、缩放、背景不透明度、界面语言与关于信息：

![设置面板](docs/screenshots/settings.png)

## 一、在 Windows 上编译打包

### 1. 安装编译环境（一次性，共 3 样）

1. **Node.js**：到 <https://nodejs.org/> 下载 LTS 安装包，双击安装（自带 npm）。
2. **Rust**：到 <https://rustup.rs/> 下载并运行 `rustup-init.exe`，一路默认即可（Windows 会自动使用 `x86_64-pc-windows-msvc` 目标）。
3. **Visual Studio C++ Build Tools**：到 <https://visualstudio.microsoft.com/visual-cpp-build-tools/> 下载「生成工具」，安装时勾选 **「使用 C++ 的桌面开发」(Desktop development with C++)**，等待约 2–3 GB 安装完成。

> 不需要 mingw-w64，也不需要单独安装 WebView2（Windows 10/11 已内置）。

装完后**重启一次终端**，让 `node`、`npm`、`cargo` 命令生效。

### 2. 打包

把本工程目录拷贝到 Windows（例如 `D:\desk-weather-win`），打开 PowerShell 或命令提示符进入该目录：

```powershell
cd D:\desk-weather-win
npm install
npm run tauri build
```

首次构建会下载 Rust 依赖，需几分钟。成功后可在以下位置找到安装包：

```
src-tauri\target\release\bundle\nsis\DeskWeatherCN_1.2.1_x64-setup.exe
src-tauri\target\release\bundle\msi\DeskWeatherCN_1.2.1_x64_en-US.msi
```

调试预览（不打包）：`npm run tauri dev`。

## 二、打包后如何安装使用

1. **安装 / 绿色版**（均可在 [Releases](https://github.com/AaronJP/desk-weather-cn-win/releases/tag/v1.2.1) 下载）：
   - **安装版**：双击 `..._x64-setup.exe`（或 `.msi`），按提示选择安装目录，可勾选创建桌面快捷方式。安装后从桌面/开始菜单打开，天气卡片即出现在桌面上。
   - **绿色版**：下载 `DeskWeatherCN_1.2.1_x64-portable.zip`，解压到任意目录后双击 `DeskWeatherCN.exe` 即可，免安装、不写注册表（「开机自动启动」选项除外）；配置与窗口位置仍保存在 `%APPDATA%\cn.aaronjp.desk-weather\`。
2. **首次设置**：默认已开启「无坐标时自动用网络定位」，无需填写坐标即可直接使用。在卡片上**右键** → 按需选择数据源、缩放、背景不透明度、界面语言、开机自动启动（若想固定某地天气，直接填写「纬度, 经度」即可，无需关闭开关；清空坐标并保存则回到网络自动定位）→ 点「保存」。

   **坐标填写格式**：只支持**十进制度**，且**纬度在前、经度在后**；分隔符可用英文逗号 `,`、中文逗号 `，` 或空格，南纬/西经在数值前加负号 `-`：
   - 温州示例：`27.999420, 120.666820`（等价写法：`27.999420，120.666820`、`27.999420 120.666820`）
   - 北京示例：`39.904200, 116.407400`
   - 悉尼示例（南纬/东经）：`-33.868800, 151.209300`
   - **暂不支持**度分秒 `27°59′57.91″N 120°40′00.55″E` 或度分 `27°59.9652′N 120°40.0092′E` 格式，请先换算为十进制度（以上两例换算后均为 `27.999420, 120.666820`）。
3. **日常操作**：
   - **双击卡片**：展开 24 小时温度/降雨曲线、7 日预报与日月农历资料；再双击收回。
   - **拖动卡片**：移动位置；位置与尺寸会自动记住，下次启动恢复。
   - **右键卡片**：打开设置或退出。
4. **配置存放**：`%APPDATA%\cn.aaronjp.desk-weather\config.json`（窗口位置为同目录 `window.json`）。
5. **卸载**：在「设置 → 应用 → 安装的应用」中卸载「DeskWeatherCN」，或删除安装目录（免安装绿色版直接删目录即可）。

## 三、同步 Linux 版更新

若在 Linux 版 `desk-weather-cn` 中改动了 `weather.js / astro.js / icons.js / lang.js / cities_cn.js`，把新文件覆盖到 `src/` 后运行：

```bash
python3 build_bundle.py
```

即可重新生成 `src/bundle.js`；Windows 与 Linux 两端逻辑永远保持一致。

## 四、实现说明

- `src/compat.js`：提供 `imports.gi.Soup / GLib / byteArray` 与 Cairo→Canvas 适配，使原版 GJS 源码在 WebView 中零改动运行。
- `src-tauri/src/lib.rs`：提供 `http_get` 命令（reqwest 发起网络请求，绕开 WebView 的 CORS 限制）、配置与窗口位置读写、开机自启（写 `HKCU\...\Run`）与退出。
- `src/bundle.js`：由 `build_bundle.py` 用 IIFE 包裹的 5 个原版模块，避免浏览器全局作用域常量重名。
