# 第一步：打开工程或源码目录

你不需要把代码搬出原目录。直接打开现有文件夹，插件即可索引源码与约束文件。

## 方式一：加载现有 FPGA 工程

1. 打开包含工程文件的文件夹，插件会自动扫描 `.xpr`、`.qpf`、`.gprj`、`.ldf`、`.prjx` 与 `.lpf`。
2. 在左侧 **FPGA 快捷控制台** 点击 **发现工程（点击一键加载）**。
3. 你也可以随时点击 [选择 FPGA 工程](command:fpgaWorkbench.selectProject) 手动指定工程文件。

## 方式二：无工程直接读源码（非工程模式）

手上只有一堆 `.v`、`.sv`、`.vhd` 源码文件夹时，无需先打开 Vivado 或 Quartus 建工程：

1. 点击 [非工程模式：打开源码目录](command:fpgaWorkbench.openNonProject)。
2. 选择当前工作区目录或任意子目录。
3. 插件自动区分设计源码、头文件、仿真源码与管脚约束，并推断顶层模块。
4. 需要缩小索引目录时，点击 [调整扫描范围](command:fpgaWorkbench.setNonProjectScope)。
