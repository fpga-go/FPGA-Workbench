# 第三步：快速写代码、对齐与例化

插件内置新手友好的中文代码工具箱，帮你省去重复手敲模块头、例化连线和仿真骨架。

## 四大高频写代码工具

1. **向导式建模块**：点击 [启动 FPGA 模块向导](command:fpgaWorkbench.createModule)，勾选时钟与复位极性即可产出规范源码。
2. **一键出仿真台**：打开任意 RTL 模块，点击 [一键产出 Testbench](command:fpgaWorkbench.generateTestbench)，自动连好时钟、复位与波形导出骨架。
3. **一键插入例化**：在目标文件中点击 [插入工程模块实例化模板](command:fpgaWorkbench.insertInstantiation)，搜索工程模块直接插入例化代码。
4. **补声明与列对齐**：例化后点击 [自动声明未定义连线](command:fpgaWorkbench.declareInstanceWires) 补齐 `wire`，再点击 [代码列对齐](command:fpgaWorkbench.alignCode) 对齐位宽与注释。

## 智能补全与中文代码模板

输入关键字、工程模块名或约束指令时，编辑器会自动弹出中文说明补全项。输入 `begin`、`module` 或 `case` 后，插件也会自动补齐配对闭合词。

在 `.v` 或 `.sv` 文件中输入以下前缀并按 `Tab`：

- `fpga-ff`：带异步或同步复位的时序 `always` 块。
- `fpga-comb`：组合逻辑 `always @(*)` 或 `always_comb` 块。
- `fpga-fsm3`：标准三段式状态机骨架。
- `fpga-cnt`：常用参数化计数器骨架。

遇到多层嵌套的 `begin` 与 `end` 时，点击 [跳转到配对块](command:fpgaWorkbench.jumpToMatchingBlock) 可在首尾关键字之间直达。
