# Paseo Obsidian Prism

为 [Paseo](https://paseo.sh) 打造的 **Obsidian Prism（黑曜棱镜）** 主题与界面精修插件。

> **致谢与来源声明 / Attribution**
>
> 本插件的 4 套核心色彩体系（Obsidian / Warm / Crystal / Alabaster）、光谱棱镜视觉语言、琉璃选中胶囊与发光竖条设计均学习并移植自 **[RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism)**（黑曜棱镜，GPL-3.0-only）。本仓库是面向 Paseo 插件架构从零实现的适配版本，遵循 GPL-3.0 开源协议。

## 功能特性

- **5 套核心配色预设（Desktop / Web / iOS / Android 全平台原生生效）**
  - **Obsidian Prism · 黑曜棱镜**（深色）：`#0B0B0E` 背景 · `#09090B` 侧栏 · `#669DF6` 钴蓝主色
  - **Obsidian Midnight · 午夜棱镜**（深色）：`#141722` 午夜蓝灰背景 · `#10131E` 侧栏 · `#5288EE` 宝石钴蓝主色
  - **Obsidian Warm · 暖曜炭黑**（深色）：`#141413` 背景 · `#10100F` 侧栏 · `#D97757` 暖陶主色
  - **Obsidian Crystal · 晶透浅蓝**（浅色）：`#F4F7FB` 背景 · `#E8EEF6` 侧栏 · `#2563EB` 钴蓝主色
  - **Obsidian Alabaster · 雪花暖白**（浅色）：`#F6F4EE` 背景 · `#EBE6DC` 侧栏 · `#C25934` 暖陶主色
- **单行流式思考块（全平台原生生效）**
  - 思考过程默认折叠为与 `Shell` / `Write` 像素齐平的单行暗色调实时流式预览，点击展开为与原生工具卡片统一的一体化思考框。
- **桌面端 / Web 棱镜视觉精修（仅选中本插件主题时自动生效，切回其他主题零残留）**
  - 聚焦输入框时的动态旋转光谱棱镜边框与黑曜景深；
  - 左侧边栏、设置页侧边栏选中项琉璃胶囊 + 3px 发光竖条；
  - 全局侧边栏与顶栏硬直分割线羽化渐隐 + 一体化顶栏；
  - 底部模型 / 思考强度选择器玻璃胶囊 + 克制的暗珊瑚半透明停止按钮；
  - 窗口顶缘棱镜流光条（独立开关，默认关闭）；
  - 浮层与命令面板毛玻璃质感；
  - 光学字体抗锯齿与 4 套界面/等宽代码字体方案 + 代码连字开关；
  - 多 Host 引用计数保护：同时安装在本地与远程 Host 时互不误清窗口样式。

- **内置 Chat ↔ TUI 原地一键切换（默认开启，可在设置中随时关闭）**
  - 在 Agent 对话标签页点击顶栏 **「切到 TUI」**，原地替换为原生 CLI TUI 终端（支持 `pi` / `omp` / `codex` / `claude` / `opencode`，支持 Paseo 内置终端 / Rex / Herdr），避免重复开 Tab；
  - 在 TUI 终端页点击 **「切回对话」**，自动关闭终端、调用 `agent.reload()` 同步最新历史并原地切回 Chat 标签；
  - 同时提供 `/tui` 斜杠命令与命令面板快捷项。

## 安装方式

要求 Paseo `>= 0.19.3`。

### 通过插件总仓安装（推荐）

```bash
paseo plugin add git:xiangsam/paseo-plugins:plugins/paseo-obsidian-prism
```

> 在 Paseo 客户端 **设置 → 插件 → 添加插件** 中直接粘贴：
> `git:xiangsam/paseo-plugins:plugins/paseo-obsidian-prism`

### 或通过独立仓库安装

```bash
paseo plugin add https://github.com/xiangsam/paseo-obsidian-prism.git
```

### 远程 Host 安装

若希望远程 Host 的 Agent 时间线也启用单行流式思考块与 TUI 切换，请在远程 Host 上同样执行：

```bash
paseo plugin add git:xiangsam/paseo-plugins:plugins/paseo-obsidian-prism
```

### 启用与自定义

1. 前往 **设置 → 外观（Settings → Appearance）** 选择任意一套 Obsidian Prism 主题；
2. 前往 **设置 → 插件 → Obsidian Prism**（或按 `Cmd+K` 搜索 `Obsidian Prism`）实时开关各项光效、思考块样式与字体方案。

## 开发与校验

```bash
npm install
npm run typecheck
paseo plugin reload paseo-obsidian-prism
```

## License

Licensed under [GNU General Public License v3.0](./LICENSE), honoring upstream [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism).
