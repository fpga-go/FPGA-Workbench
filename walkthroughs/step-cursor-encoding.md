# 第四步：gVim 横行竖列色块与中文防乱码

插件默认保持原生竖线光标并启用横行竖列色块带。同时按 Vivado 版本守护中文注释编码。

## gVim 十字光标与固定列分块

- 点击 [切换 gVim 方块十字光标](command:fpgaWorkbench.toggleCursorGuides) 可随时开关横行竖列高亮带。
- 点击 [选择十字光标形状与样式](command:fpgaWorkbench.configureCursorGuides) 可按需切换实心方框、空心方框或细线准星。
- 点击 [开关仿 Vim 固定列暗色分块](command:fpgaWorkbench.configureColorColumns) 可在 `16 / 32 / 56 / 80` 等列号绘出纵向对齐参考列。

## Vivado 2024.2 中文编码分界规则

不同版本的 Vivado 内置编辑器对中文注释采用不同默认编码：

| 工程环境 | 推荐编码 | 原因说明 |
|---|---|---|
| Vivado 2024.1 及更早版本 | `GB2312` | 旧版 Vivado 内置编辑器默认按 `GB2312` 读写中文注释 |
| Vivado 2024.2 及更新版本 | `UTF-8` | 新版 Vivado 内置编辑器默认按无 BOM 的 `UTF-8` 读写 |
| Quartus / Gowin / 通用源码 | `UTF-8` | 跨平台工具与版本控制推荐统一采用无 BOM 的 `UTF-8` |

当旧工程文件出现 `U+FFFD` 菱形问号乱码时，切勿直接保存。请点击 [查看编码建议](command:fpgaWorkbench.encodingAdvice) 或一键开启中文编码自动识别，通过 `GB18030 / GB2312` 重新打开。
