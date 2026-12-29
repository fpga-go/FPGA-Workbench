# 第五步：免配 PATH 语法体检与中文提示

写完代码不用切回笨重的综合流程，保存文件即可在编辑器里提前拦截语法拼写与位宽问题。

## 双层语法体检

1. **内置实时语义分析**：点击 [开关内置 slang 语义诊断](command:fpgaWorkbench.configureSlangDiagnostics)，无需安装外部软件即可实时发现未声明信号与端口不匹配。
2. **本地编译器复核（免配 PATH）**：点击 [开关编译器语法检查](command:fpgaWorkbench.configureLint)，插件会自动搜索本机 Vivado、Quartus、Gowin、ModelSim 或 `iverilog`。你无需手动添加系统环境变量 `PATH`。
3. **手动触发体检**：随时点击 [检查当前文件或工程语法](command:fpgaWorkbench.runLint) 立即复核当前模块。

## 中文白话原因提示

编译器输出的英文提示会自动附上中文白话解释与排查方向：

- 漏写分号、括号不配对或 `begin / end` 未闭合时，直接标出上下文位置。
- 信号未声明或在 `always` 块中误用 `wire` 赋值时，直接提示应改为 `reg / logic` 还是 `assign`。
