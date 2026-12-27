# Shirine 图标

这里存放供 Astro 直接读取的本地 SVG。站点使用的 Iconify 图标由 `scripts/generate-icons.ts` 生成清单，桌面导航和移动抽屉共用该清单。请勿手动修改 `src/generated` 下的生成文件。

## 按页面加载

- 在项目根目录运行 `bun scripts/generate-icons.ts`。图标名要写成完整字符串，生成器会扫描前台组件、配置和后台工作区。构建时只从本地清单读取 SVG。
- 前台常用图标由 `Icon.svelte` 注册。后台编辑、审核和账号设置从 `./workspace-icons` 导入图标组件，概览页保留自己的小型图标集。
- 导航、名片、动态及其他可编辑内容使用 `extraReaderIcons` 提取当前页额外需要的图标。将返回值随组件参数传入，在组件初始化时调用 `registerPageIcons`。传入图标名称即可，禁止把用户输入的 SVG 作为图标数据。
- 动态翻页或后台打开导航编辑器后，若遇到当前页没有的图标，可调用 `loadContentIcons` 按需加载本地补充库。普通表情、已有图标和外部图片地址不会触发补充库下载。

名片的 `feishu.svg` 来自 [Semi Design 的飞书图标](https://github.com/DouyinFE/semi-design/blob/main/packages/semi-icons/src/svgs/feishu_logo.svg)，取自 `@douyinfe/semi-icons@2.105.2`。仅将黑色填充改为跟随主题的 `currentColor`。[随包许可](./feishu.LICENSE.txt)保留在同一目录。
