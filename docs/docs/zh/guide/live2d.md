# Live2D 看板娘集成

Shirine 集成了基于 **Pio 看板娘组件**的二次元交互系统。

---

## 一、渲染方式

传统博客在全局引入 Live2D 看板娘时，经常遇到脚本污染、全局 CSS 冲突（如 Tailwind 类名覆盖）、页面无刷新跳转导致动画重复初始化等棘手问题。

Shirine 在同源 iframe 中运行 `client/public/pio/live2d-host.html`。宿主页面负责模型和 Canvas 渲染，`Live2DControl.svelte` 管理拖动、气泡、显隐和功能图标。请仅使用可信的渲染脚本。

---

## 二、双端独立控制与访客悬浮按钮

1. **后台独立控制**：
   管理员可在后台 **系统与设置** 中独立控制：
   - **前台博客页面**使用 `live2dGuestEnabled`。
   - **后台管理页面**使用 `live2dAdminEnabled`。

2. **访客端快捷开关**：
   点击左下角的半透明按钮即可收起或唤回看板娘。主动收起只在当前标签页生效。直接拖动人物即可调整位置，前台和后台分别记住位置。手机上展开评论时，看板娘会暂时让出编辑区域。

---

## 三、模型与资源存放

看板娘资源统一存放在客户端静态目录：
```
client/public/pio/
├── live2d-host.html
├── l2d-widget.min.js
├── live2d.min.js
├── live2dcubismcore.min.js
└── models/NOIR/noir.model3.json
```
更换模型时请一并提供模型描述引用的纹理、动作、物理文件和模型数据。默认模型的预加载清单在 `Live2DPreload.astro`。
