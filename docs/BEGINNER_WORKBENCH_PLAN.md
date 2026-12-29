# FPGA Workbench 0.4.1 新手友好与灵活编辑架构方案

记录日期：2026-12-28。
目标版本：0.4.1（本地预发布）。
设计定位：面向中文初学者零门槛入门与日常灵活编写 FPGA 代码。

## 诊断的七项新手痛点

1. **功能入口分散**：新手打开文件夹后找不到工程开关、模板入口与视觉开关。
2. **中文编码易乱码**：Vivado 2024.2 以前版本默认 `GB2312`，直接用 UTF-8 保存会损坏中文注释。
3. **从零写模块门槛高**：缺少带时钟、复位、状态机与仿真平台的中文向导。
4. **手工对齐与连线繁琐**：端口声明、例化参数及未声明连线靠手工逐行补齐。
5. **缺少工程感知补全**：编写 RTL 与约束时不能直接补全当前模块信号与顶层端口。
6. **长代码列对齐吃力**：阅读宽总线与例化列表时缺少 gVim 方块光标、固定列分块与配对块跳转。
7. **语法检查门槛高**：编译器未加入系统 `PATH` 时无法运行，英文编译错误难以定位原因。

## 四大支柱架构

### 支柱一：新手引导、控制中心与编码防乱码

- **侧栏控制中心（`src/control-center.js`）**：在侧栏顶部提供中文总控树与状态栏快捷菜单。
- **自动发现工程**：扫描工作区浅层目录中的 `.xpr`、`.qpf`、`.gprj`、`.ldf` 与 `.prjx`，支持一键加载。
- **图文新手向导（`walkthroughs/*.md`）**：内置五步中文入门卡片，覆盖加载、跳转、编写、光标与语法检查。
- **编码推荐与乱码守护（`src/encoding-guard.js`）**：按 Vivado `2024.2` 分界推荐 `GB2312` 或 `UTF-8`。
- **保存安全边界**：检测到替代字符 `\uFFFD` 且磁盘为 `GB18030` 字节时主动预警，不静默改写源文件。

### 支柱二：灵活编辑与中文代码套件

- **模块与仿真向导（`src/editing-tools.js`）**：引导生成时序、三段式状态机、组合逻辑、AXI-Stream 模块与 Testbench。
- **代码列对齐与补连线**：支持端口、信号与例化列对齐，自动扫描例化并补充未声明 `wire` 连线。
- **工程感知补全（`src/completion.js`）**：在 HDL 中补全端口、参数、信号与工程模块，在约束中补全顶层端口。
- **块自动闭合**：输入 `begin`、`case`、`generate` 等块起始关键字回车后自动补齐闭合关键字。
- **新手代码片段（`snippets/*.json`）**：内置时序块、状态机、计数器、边沿检测、跨时钟域打拍与约束片段。

### 支柱三：gVim 视觉阅读与配对块跳转

- **色块带与原生光标（`src/cursor-guides.js`）**：默认保持原生竖线光标并启用无边框横行竖列色块带。支持按需切换小方框光标。
- **固定列暗色分块（`colorcolumn`）**：支持按预设或自定列号渲染 `1ch` 纵向暗色分块带，跨空行连续对齐。
- **配对块跳转（`src/block-nav.js`）**：支持 `begin` 与 `end`、`module` 与 `endmodule` 等嵌套结构双向跳转与选区。

### 支柱四：免设环境变量语法检查与多工具链扩展

- **本地编译器探测（`src/eda-toolchains.js`）**：未设置系统 `PATH` 时自动扫描本地 Vivado、Icarus 与 ModelSim 安装目录。
- **中文白话错误提示（`src/lint-explain.js`）**：为 25 类以上高频编译与语义错误附加中文原因与修复提示。
- **Quartus 与高云支持**：新增 Quartus `.qpf`/`.qsf` 与高云 `.gprj`/`.cst` 工程加载、管脚解析与语法着色。

## 默认开关与无侵入原则

| 设置项 | 默认值 | 设计原因 |
|---|---|---|
| `fpgaWorkbench.cursor.enabled` | `true` | 默认提供无边框横行竖列色块对齐体验 |
| `fpgaWorkbench.cursor.cursorStyle` | `"inherit"` | 默认保持原生竖线输入光标，可按需切换实心或空心小方框 |
| `fpgaWorkbench.cursor.style` | `"block"` | 采用无边框柔和色块，避免细线干扰代码阅读 |
| `fpgaWorkbench.cursor.colorColumns` | `[]` | 固定列暗色分块默认关闭，按需一键开启预设列 |
| `fpgaWorkbench.cursor.inlinePosition` | `false` | 行尾实时行列提示默认关闭，保持代码行尾清爽 |
| `fpgaWorkbench.cursor.statusBar` | `false` | 底部状态栏标尺默认关闭，可从控制中心一键开启 |
| `fpgaWorkbench.hover.enabled` | `false` | 悬停详情默认关闭，避免鼠标移动频繁弹出浮窗 |
| `fpgaWorkbench.constraints.portCodeLens` | `false` | 顶层端口约束摘要默认关闭，不改变代码行距 |
| `fpgaWorkbench.minimap.commentHeaders` | `false` | 缩略图注释放大默认关闭，开启后默认用 `block` 风格 |
| `fpgaWorkbench.encoding.guard` | `true` | 默认开启 `GB2312`/`GBK` 乱码识别与保存前预警 |
| `fpgaWorkbench.completion.enabled` | `true` | 默认开启工程信号与约束端口智能补全 |
| `fpgaWorkbench.editing.autoCloseBlocks` | `true` | 默认开启回车自动补齐 `end` 等闭合块 |
| `fpgaWorkbench.diagnostics.chineseHints` | `true` | 开启语法检查或诊断后默认附带中文白话解释 |

插件启动在默认状态下保持零工作区文件写入，不在用户工程目录生成 `.vscode` 或临时文件。
