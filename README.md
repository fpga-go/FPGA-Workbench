# FPGA Workbench · 工程导航

任意目录打开文件夹，选中工程文件，剩下的交给我吧。

## 核心功能

- **多工具链与新手控制台**：自动识别 Vivado `.xpr`、Quartus `.qpf`/`.qsf`、高云 `.gprj`/`.cst`、Diamond `.lpf`/`.ldf`、Libero `.prjx` 与 Filelist `.f`。也可直接打开源码目录。侧栏置顶 **FPGA 快捷控制台**，内置 3 分钟中文图文新手向导。
- **模块层级与跨层导航**：侧栏展开实例树并与编辑器双向同步高亮。支持 Verilog、SystemVerilog 与 VHDL 混合跳转，约束管脚可跳回顶层 RTL。可选开启悬停详情与顶层端口约束摘要。
- **灵活编辑与防乱码**：内置模块生成向导、一键生成 Testbench、代码列对齐与未声明 `wire` 自动补齐。支持智能补全、`begin...end` 自动闭合与中文代码片段。按 Vivado `2024.2` 分界推荐 `GB2312` 或 `UTF-8`，并在乱码保存前预警。
- **gVim 视觉与语法着色**：HDL、Tcl 及 `.xdc`/`.sdc`/`.qsf`/`.cst`/`.pdc`/`.lpf` 默认跟随主题着色。默认保持原生竖线光标并开启无边框横行竖列色块。支持可选 gVim 小方框光标、固定列暗色分块与配对块跳转。
- **免设环境变量语法检查**：内置可选 Lint 视图与 `slang-server` 实时诊断。未设系统 `PATH` 时自动探测本机编译器，高频错误自动附带中文白话提示。内置独立 Filelist 导出脚本。

## 使用方法

1. 在 VS Code 中打开任意工作文件夹，点击左侧 **FPGA Workbench** 图标进入 **FPGA 快捷控制台**。
2. 点击 **发现工程（一键加载）**、**选择工程** 或 **非工程模式**，也可点击 **3 分钟中文图文新手向导** 分步上手。
3. 使用以下常用操作阅读与编写代码：
   - **`Ctrl + 鼠标左键` / `F12`**：跳转定义，查看信号引用或端口连接。在约束文件中点击端口可跳回顶层 RTL。
   - **灵活写代码**：在控制台或右键菜单生成模块与 Testbench、插入例化模板或补齐未声明 `wire`。也可一键对齐代码列或跳转配对块。
   - **gVim 光标与缩略图**：默认启用横行竖列色块并保持原生竖线光标。可按需切换小方框光标、固定列分块、实时行列标尺与缩略图注释标题放大。
   - **编码守护与语法检查**：按 Vivado `2024.2` 分界检查中文编码，开启语法检查后可直接查看中文白话错误提示。

## 环境与文档

- **运行环境**：VS Code 1.96+，Windows x64。内置 `slang-server`（Verilog/SystemVerilog）与 VHDL 结构索引。
- **详细文档**：[使用说明](https://github.com/fpga-go/FPGA-Workbench/blob/main/docs/USAGE.md) · [语法检查说明](https://github.com/fpga-go/FPGA-Workbench/blob/main/docs/LINT.md) · [更新记录](https://github.com/fpga-go/FPGA-Workbench/blob/main/CHANGELOG.md)
- **项目链接**：[仓库](https://github.com/fpga-go/FPGA-Workbench) · [问题反馈](https://github.com/fpga-go/FPGA-Workbench/issues) · [VS Code 市场](https://marketplace.visualstudio.com/items?itemName=fpga-go.fpga-workbench) · [MIT 许可](https://github.com/fpga-go/FPGA-Workbench/blob/main/LICENSE.txt) · [第三方许可](https://github.com/fpga-go/FPGA-Workbench/blob/main/THIRD_PARTY_NOTICES.txt)
