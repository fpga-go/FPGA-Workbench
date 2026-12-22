# FPGA Workbench · 工程导航

任意目录打开文件夹，选中工程文件，剩下的交给我吧。

## 核心功能

- **多工具链与非工程模式**：自动识别 Vivado `.xpr`、Diamond `.lpf`/`.ldf`、Libero `.prjx` 与 Filelist `.f`。也可直接打开源码目录或 HDL 文件，范围限制在当前打开目录内。
- **模块层级与同步高亮**：侧栏展开实例树，点击节点进入源码。在编辑器中选中实例，左侧层级自动展开并高亮对应节点。
- **跨层级定义与信号跳转**：支持 Verilog、SystemVerilog 与 VHDL 混合导航。按住 `Ctrl` 并点击模块、端口或信号，查看定义、本模块引用与上层连接。
- **语法着色与阅读辅助**：Verilog、SystemVerilog、VHDL 及 `.xdc`/`.sdc`/`.pdc`/`.lpf`/`.tcl` 默认跟随主题着色。支持 Sticky Scroll 模块标题、中文缩略图标题（`fpga-mark`、`fpga-region`）和可选固定/自定义配色。
- **实例化模板**：右键 HDL 源码可复制当前模块的实例化模板。运行“插入工程模块实例化模板”可在光标处插入实例，支持跨语言模板与可选端口注释。
- **语法检查与 Filelist 导出**：内置可选 Lint 视图，支持 Icarus、Vivado 与 ModelSim（默认关闭）。内置独立 Filelist 导出脚本，供命令行与其他工具调用。

## 使用方法

1. 在 VS Code 中打开任意工作文件夹，点击左侧 **FPGA Workbench** 图标。
2. 点击 **选择工程** 选中工程文件，或点击 **非工程模式** 打开源码目录或 HDL 文件。
3. 使用以下常用操作阅读与编辑代码：
   - **`Ctrl + 鼠标左键` / `F12`**：跳转模块定义，查看信号引用或端口上层连接。
   - **右键 → FPGA 菜单**：运行本工程内的定义速览、跳转、引用查找或复制/插入实例化模板。
   - **命令面板 → `FPGA`**：切换工程/顶层/配色方案、导出 Filelist 或启用语法检查。
   - **代码片段**：输入 `fpga-mark` 插入缩略图中文标题，输入 `fpga-region` 插入可折叠分区。

## 环境与文档

- **运行环境**：VS Code 1.96+，Windows x64。内置 `slang-server`（Verilog/SystemVerilog）与 VHDL 结构索引。
- **详细文档**：[使用说明](https://github.com/fpga-go/FPGA-Workbench/blob/main/docs/USAGE.md) · [语法检查说明](https://github.com/fpga-go/FPGA-Workbench/blob/main/docs/LINT.md) · [更新记录](https://github.com/fpga-go/FPGA-Workbench/blob/main/CHANGELOG.md)
- **项目链接**：[仓库](https://github.com/fpga-go/FPGA-Workbench) · [问题反馈](https://github.com/fpga-go/FPGA-Workbench/issues) · [VS Code 市场](https://marketplace.visualstudio.com/items?itemName=fpga-go.fpga-workbench) · [MIT 许可](https://github.com/fpga-go/FPGA-Workbench/blob/main/LICENSE.txt) · [第三方许可](https://github.com/fpga-go/FPGA-Workbench/blob/main/THIRD_PARTY_NOTICES.txt)
