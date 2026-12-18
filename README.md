# 星轨律动 · STARBEAT

支持多指触控的下落式音乐游戏。网页版可离线运行，Android 版采用竖屏布局。为方便从 1.0.0 覆盖安装，手机桌面沿用原应用名称和包名。

## 核心特性

- **四种音符**
  - **单键音符**：落至判定线点击，支持双押同步连线提示
  - **长条音符**：按住不放持续叠加连击（Tick Combo）直至尾端
  - **方向箭头滑键（`←` / `→`）**：触碰并沿箭头方向滑动触发，支持连续折返滑键
  - **蛇形滑条**：按住并沿 3D 透视折线带平滑滑动跟随
- **经典玩法与系统**
  - **4 键 / 5 键 / 6 键**、**简单 / 一般 / 困难**、**1x ~ 5x 下落流速**
  - **PERFECT / GREAT / MISS** 判定、**30 连击 FEVER ×2**、血条与练习不死模式、**SSS ~ D** 结算评级与本地最高分存档
  - 28 首 Web Audio 合成曲，包含精选 4 首和舒缓、律动、疾速各 8 首。每首可选 3 种键数和 3 档难度，共 252 套谱面。曲库包含原创音乐和古典改编
  - 选歌时可试听 12 秒。原创舞者在试听和演奏时跟随音频时钟，进入 FEVER 时变换动作
  - 支持**导入本地 MP3 / WAV / OGG 音乐**自动识别节拍生成谱面
  - 内置**节拍延迟校准器**与 **AutoPlay 自动演示**
- **Android 原生触控增强**
  - 沉浸式全屏 + 刘海屏适配 + 屏幕常亮 + 禁用长按文本菜单与误触回弹
  - 竖屏启动进入选歌页，曲目列表可独立滚动，试听和开始按钮位于底部
  - 原生 `VibrationEffect` 打击震动反馈、本地音频文件选择器、切后台自动暂停与返回键拦截

## 目录结构

```text
rhythm-master/
├── web/                     # HTML5 版本（双击 index.html 即可直接游玩）
│   ├── index.html
│   ├── style.css
│   ├── audioEngine.js
│   ├── songs.js
│   ├── dancer.js
│   └── game.js
└── android/                 # Android 原生外壳工程（Gradle 9.6 / AGP 9.4 / minSdk 24）
    ├── app/
    │   └── src/main/
    │       ├── java/com/codex/rhythmmaster/MainActivity.java
    │       ├── assets/www/  # 打包内置的 Web 游戏资源
    │       └── res/         # 自适应矢量霓虹图标与主题配置
    └── sync-and-build.ps1   # 一键同步 web/ 资源并重新打包 APK
```

## 快速开始

### 1. 网页版直接游玩
直接用浏览器打开 `web/index.html` 即可开始（支持手机触屏、电脑鼠标拖拽、键盘 `D F J K` / `D F Space J K` / `S D F J K L`）。

### 2. 检查谱面和编译 Android APK
1. 在仓库根目录运行 `node tests/charts.cjs` 检查旋律、时间点、轨道范围和重复生成一致性。
2. 在 `android/` 目录配置 `local.properties` 指向本机 Android SDK 路径（`sdk.dir=...`）。
3. 运行 `./android/sync-and-build.ps1` 同步 `web/` 并输出 `android/app/build/outputs/apk/debug/app-debug.apk`。
