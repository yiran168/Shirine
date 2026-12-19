<script lang="ts">
  let { copyToClipboard }: { copyToClipboard: (value: string) => Promise<void> } = $props();
</script>

<div class="legacy-examples">
<!-- 1. Frontmatter Template -->
<div id="legacy-frontmatter" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>📑 文章元数据完整模板 (YAML Frontmatter)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('---\ntitle: "新博文标题"\npublished: 2026-09-24\ndescription: "文章精炼摘要描述，用于前台卡片展示与 SEO 元数据"\ncategory: "技术探索"\ntags: ["Astro", "Shirine", "Svelte"]\nimage: "./cover.webp"\ndraft: false\npinned: false\npermissionType: "public"\n---\n')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制 Frontmatter
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">放置于博文 Markdown 文件的最顶部，配置文章标题、发布日期、分类、标签与封面图路径。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>---
title: "新博文标题"
published: 2026-09-24
description: "文章精炼摘要描述，用于前台卡片展示与 SEO 元数据"
category: "技术探索"
tags: ["Astro", "Shirine", "Svelte"]
image: "./cover.webp"
draft: false
pinned: false
permissionType: "public"
---</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 flex flex-wrap gap-2 items-center">
      <span class="px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-bold">📑 新博文标题</span>
      <span class="px-2.5 py-1 rounded-lg bg-[var(--surface-container)] text-[var(--on-surface-variant)] text-xs">📅 2026-09-24</span>
      <span class="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-medium">🏷️ 技术探索</span>
      <span class="px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-mono">#Astro #Shirine</span>
      <span class="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs">🌐 公开可见</span>
    </div>
  </div>
</div>

<!-- 2. Basic Formatting -->
<div id="legacy-basic" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🖋️ 基础文本排版 (Headings, Bold, Lists, Tables)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('## 二级标题\n### 三级标题\n\n**加粗文字**，*斜体文字*，~~删除线~~，==高亮标记==。\n\n> 这是一个经典引用段落。\n\n- 无序列表项 A\n- 无序列表项 B\n  - 嵌套列表项\n\n1. 有序编号 1\n2. 有序编号 2\n\n- [x] 已完成的任务\n- [ ] 待完成的任务清单\n\n| 模块名称 | 状态 | 说明 |\n| :--- | :---: | ---: |\n| 认证授权 | ✅ 已就绪 | JWT + Session 双模 |\n| 罗盘导航 | ✅ 已就绪 | 4 组预设 |')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制基础语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持标准 GFM（GitHub Flavored Markdown）所有排版特性，包括表格、任务清单与脚注。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>## 二级标题
### 三级标题

**加粗文字**，*斜体文字*，~~删除线~~，==高亮标记==。

> 这是一个经典引用段落。

- 无序列表项 A
- 无序列表项 B
  - 嵌套列表项

1. 有序编号 1
2. 有序编号 2

- [x] 已完成的任务
- [ ] 待完成的任务清单

| 模块名称 | 状态 | 说明 |
| :--- | :---: | ---: |
| 认证授权 | ✅ 已就绪 | JWT + Session 双模 |</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-3">
      <h3 class="text-base font-bold text-[var(--on-surface)] border-b border-[var(--outline-variant)]/10 pb-1">示例二级标题</h3>
      <p class="text-xs text-[var(--on-surface-variant)]">
        <strong class="text-[var(--on-surface)]">加粗文字</strong>，<em>斜体文字</em>，<del class="line-through opacity-70">删除线</del>，<mark class="bg-primary/20 text-primary px-1 rounded">高亮标记</mark>。
      </p>
      <blockquote class="border-l-4 border-primary pl-3 py-1 text-xs text-[var(--on-surface-variant)] bg-primary/5 rounded-r-xl">
        这是一个经典引用段落。
      </blockquote>
      <div class="flex items-center gap-4 text-xs">
        <label class="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
          <input type="checkbox" checked disabled class="rounded" /> 已完成任务
        </label>
        <label class="flex items-center gap-1.5 text-[var(--on-surface-variant)]">
          <input type="checkbox" disabled class="rounded" /> 待完成任务
        </label>
      </div>
    </div>
  </div>
</div>

<!-- 3. Keyboard & Super/Subscript -->
<div id="legacy-kbd" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>⌨️ 键盘快捷键与上标下标 (Keyboard & Super/Subscript)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('按下 <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> 打开命令面板。\n\nMac 用户请按下 <kbd>⌘</kbd> + <kbd>K</kbd> 唤出全局检索。\n\n水分子化学式为 H<sub>2</sub>O，爱因斯坦方程 E = mc<sup>2</sup>。')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制按键与上下标
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">用于编写键盘快捷键操作指南或科学公式上下标文本。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>按下 &lt;kbd&gt;Ctrl&lt;/kbd&gt; + &lt;kbd&gt;Shift&lt;/kbd&gt; + &lt;kbd&gt;P&lt;/kbd&gt; 打开命令面板。
Mac 用户请按下 &lt;kbd&gt;⌘&lt;/kbd&gt; + &lt;kbd&gt;K&lt;/kbd&gt; 唤出全局检索。

水分子化学式为 H&lt;sub&gt;2&lt;/sub&gt;O，爱因斯坦方程 E = mc&lt;sup&gt;2&lt;/sup&gt;。</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-2 text-xs">
      <p>
        全局搜索快捷键：
        <kbd class="px-2 py-0.5 rounded-lg border border-[var(--outline)]/40 bg-[var(--surface-container)] shadow-sm font-mono text-[11px] font-semibold text-[var(--on-surface)]">Ctrl</kbd> +
        <kbd class="px-2 py-0.5 rounded-lg border border-[var(--outline)]/40 bg-[var(--surface-container)] shadow-sm font-mono text-[11px] font-semibold text-[var(--on-surface)]">K</kbd>
      </p>
      <p>化学式：H<sub>2</sub>O ｜ 经典力学：E = mc<sup>2</sup></p>
    </div>
  </div>
</div>

<!-- 4. Footnotes -->
<div id="legacy-footnotes" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>⚓ 引用段落与文末脚注 (Blockquotes & Footnotes)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('这是一个带有学术来源的声明观点[^1]，以及另一个解释词汇[^2]。\n\n> 这是一个经典引用区块。\n>> 支持嵌套多级引用。\n>\n> — 鲁迅\n\n[^1]: 这是脚注的具体文献出处或详细背景注解。\n[^2]: 这是第二个脚注的解释内容。点击后可双向锚点跳转。')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制引用与脚注
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">在正文使用 <code>[^1]</code> 标记，并在文末编写对应解释，读者点击即可平滑跳转到文末注释并返回。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>这是一个带有学术来源的声明观点[^1]，以及另一个解释词汇[^2]。

[^1]: 这是脚注的具体文献出处或详细背景注解。
[^2]: 这是第二个脚注的解释内容。点击后可双向锚点跳转。</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-2 text-xs">
      <p>Shirine 架构全面支持边缘分布式存储技术<sup class="text-primary font-bold cursor-pointer hover:underline">[1]</sup>与全栈无感 SSR。</p>
      <div class="pt-2 border-t border-[var(--outline-variant)]/20 text-[11px] text-[var(--on-surface-variant)]">
        <p><span class="font-bold text-primary">[1]</span> Cloudflare D1 分布式数据库规范。 <span class="text-primary cursor-pointer">↩</span></p>
      </div>
    </div>
  </div>
</div>

<!-- 5. Admonitions -->
<div id="legacy-admonitions" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>💡 警告与提示卡片 (Admonitions: note, tip, important, warning, caution)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::note[说明标注]\n这是一个通用的说明信息标注卡片。\n:::\n\n:::tip[实用技巧]\n推荐在编写教程时使用此提示框，突出核心操作秘诀。\n:::\n\n:::important[重要提醒]\n特别关键的注意要点，提醒读者切勿遗漏。\n:::\n\n:::warning[警示信息]\n操作过程中可能出现的意外隐患与警告。\n:::\n\n:::caution[危险操作]\n可能导致数据丢失或严重异常的高危操作提醒。\n:::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制全套卡片语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">采用 Directive 风格三冒号包裹，内置 note, tip, important, warning, caution 5 大语义配色及 Material 3 图标。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::note[说明标注]
这是一个通用的说明信息标注卡片。
:::

:::tip[实用技巧]
推荐在编写教程时使用此提示框，突出核心操作秘诀。
:::

:::warning[警示信息]
操作过程中可能出现的意外隐患与警告。
:::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="space-y-2 text-xs">
      <div class="p-3.5 rounded-2xl bg-blue-500/10 border-l-4 border-blue-500 text-blue-900 dark:text-blue-100 flex items-start gap-2.5">
        <span class="text-blue-500 text-base">📘</span>
        <div><strong class="block font-semibold">说明标注</strong>通用的辅助信息卡片，补充上下文背景。</div>
      </div>
      <div class="p-3.5 rounded-2xl bg-emerald-500/10 border-l-4 border-emerald-500 text-emerald-900 dark:text-emerald-100 flex items-start gap-2.5">
        <span class="text-emerald-500 text-base">💡</span>
        <div><strong class="block font-semibold">实用技巧</strong>推荐在编写技术教程时使用，突出核心操作快捷方式。</div>
      </div>
      <div class="p-3.5 rounded-2xl bg-amber-500/10 border-l-4 border-amber-500 text-amber-900 dark:text-amber-100 flex items-start gap-2.5">
        <span class="text-amber-500 text-base">⚠️</span>
        <div><strong class="block font-semibold">警示信息</strong>注意环境变量填写规范，避免线上构建异常中断。</div>
      </div>
    </div>
  </div>
</div>

<!-- 6. Expressive Code -->
<div id="legacy-code" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>💻 增强代码块 (Expressive Code)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('```ts title="src/utils/demo.ts" {2,4-5}\nexport function greeting(name: string): string {\n  // 这一行将被高亮标注\n  const message = `Hello, ${name}!`;\n  console.log(message);\n  return message;\n}\n```')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制代码块语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持文件名标题栏 <code>title="..."</code>、指定行高亮 <code>&#123;1,3-5&#125;</code>、差异标记 <code>// [!code ++]</code> 与终端命令复制。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>```ts title="src/utils/demo.ts" &#123;2,4-5&#125;
export function greeting(name: string): string &#123;
  // 这一行将被高亮标注
  const message = \`Hello, $&#123;name&#125;!\`;
  console.log(message);
  return message;
&#125;
```</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="rounded-2xl border border-[var(--outline-variant)]/30 bg-[#1e1e2e] text-[#cdd6f4] font-mono text-xs overflow-hidden shadow-md">
      <div class="flex items-center justify-between px-4 py-2 bg-[#181825] border-b border-[#313244] text-[11px] text-[#a6adc8]">
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block"></span>
          <span class="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span>
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
          <span class="ml-2 font-medium text-white/90">src/utils/demo.ts</span>
        </div>
        <span class="text-[10px] bg-white/10 px-2 py-0.5 rounded">TypeScript</span>
      </div>
      <div class="p-3 leading-relaxed">
        <div class="text-[#a6adc8]"><span class="inline-block w-6 text-[#585b70] text-right mr-3">1</span><span class="text-[#cba6f7]">export function</span> <span class="text-[#89b4fa]">greeting</span>(name: <span class="text-[#f9e2af]">string</span>) &#123;</div>
        <div class="bg-primary/20 text-white font-semibold -mx-3 px-3 border-l-2 border-primary"><span class="inline-block w-6 text-primary text-right mr-3">2</span>  <span class="text-[#a6adc8]">// 这一行已被高亮标注</span></div>
        <div><span class="inline-block w-6 text-[#585b70] text-right mr-3">3</span>  <span class="text-[#cba6f7]">return</span> \`Hello, $&#123;name&#125;!\`;</div>
        <div><span class="inline-block w-6 text-[#585b70] text-right mr-3">4</span>&#125;</div>
      </div>
    </div>
  </div>
</div>

<!-- 7. Math & Mermaid -->
<div id="legacy-math" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>📐 数学公式与 Mermaid 流程图 (KaTeX & Diagrams)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('行内公式如质能方程：$E = mc^2$\n\n块级复杂公式：\n$$\n\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}\n$$\n\n```mermaid\ngraph TD;\n    A[编写文章] --> B(实时渲染预览);\n    B --> C{是否发布?};\n    C -- 是 --> D[前台访客浏览];\n    C -- 否 --> E[存为草稿];\n```')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制公式图表语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">原生内置 KaTeX 渲染引擎与 Mermaid 图表引擎，无须手动引入任何额外外部脚本。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>行内公式如质能方程：$E = mc^2$

块级复杂公式：
$$
\\sum_&#123;n=1&#125;^\\infty \\frac&#123;1&#125;&#123;n^2&#125; = \\frac&#123;\\pi^2&#125;&#123;6&#125;
$$

```mermaid
graph TD;
A[编写文章] --> B(实时渲染预览);
B --> C&#123;是否发布?&#125;;
C -- 是 --> D[前台访客浏览];
```</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-3">
      <div class="text-center py-2 font-serif text-sm bg-[var(--surface-container)]/50 rounded-xl">
        <span class="italic font-bold">E</span> = <span class="italic font-bold">m</span><span class="italic font-bold">c</span><sup>2</sup>
        &nbsp;&nbsp;｜&nbsp;&nbsp;
        <span>∑<sub>n=1</sub><sup>∞</sup> 1/n² = π² / 6</span>
      </div>
      <div class="flex items-center justify-center gap-2 text-xs py-2">
        <span class="px-3 py-1 rounded-lg bg-primary text-white font-medium">编写文章</span>
        <span>➔</span>
        <span class="px-3 py-1 rounded-lg bg-[var(--surface-container-high)] text-[var(--on-surface)]">实时预览</span>
        <span>➔</span>
        <span class="px-3 py-1 rounded-lg bg-emerald-600 text-white font-medium">发布呈现</span>
      </div>
    </div>
  </div>
</div>

<!-- 8. Collapse Panels & Tabs -->
<div id="legacy-tabs" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>📂 折叠面板与分栏选项卡 (Collapse & Tabs)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::collapse[点击展开阅读详情与配置说明]\n这里是折叠内部的详细长文本内容，默认收起，保持页面清爽。\n:::\n\n:::tabs\n== pnpm\n```bash\npnpm install\n```\n== bun\n```bash\nbun install\n```\n== npm\n```bash\nnpm install\n```\n:::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制折叠分栏语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">用于长篇内容折叠隐藏、以及多包管理器命令对比切换。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::collapse[点击展开阅读详情与配置说明]
这里是折叠内部的详细长文本内容，默认收起，保持页面清爽。
:::

:::tabs
== pnpm
```bash
pnpm install
```
== bun
```bash
bun install
```
:::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-3">
      <details class="group rounded-xl border border-[var(--outline-variant)]/30 p-3 bg-[var(--surface)]">
        <summary class="font-semibold text-xs text-[var(--on-surface)] cursor-pointer list-none flex items-center justify-between">
          <span>▶ 点击展开阅读详情与配置说明</span>
          <span class="text-[10px] text-primary">展开/收起</span>
        </summary>
        <p class="mt-2 text-xs text-[var(--on-surface-variant)] border-t border-[var(--outline-variant)]/15 pt-2">
          这里是折叠内部的详细长文本内容，默认收起，保持页面清爽与阅读沉浸感。
        </p>
      </details>
      <div class="rounded-xl border border-[var(--outline-variant)]/30 overflow-hidden">
        <div class="flex bg-[var(--surface-container-high)] text-xs border-b border-[var(--outline-variant)]/20">
          <span class="px-4 py-1.5 font-bold text-primary border-b-2 border-primary bg-[var(--surface)]">pnpm</span>
          <span class="px-4 py-1.5 text-[var(--on-surface-variant)]">bun</span>
          <span class="px-4 py-1.5 text-[var(--on-surface-variant)]">npm</span>
        </div>
        <div class="p-3 bg-[var(--surface-container-low)] font-mono text-xs text-[var(--on-surface)]">pnpm install</div>
      </div>
    </div>
  </div>
</div>

<!-- 9. Video Embeds (NEW) -->
<div id="legacy-video" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🎬 视频平台内嵌 (Bilibili, YouTube & HTML5 Video)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('::bilibili[BV1GJ411x7h7]\n\n::youtube[dQw4w9WgXcQ]\n\n::artplayer{src="https://example.com/video/demo.mp4" title="Shirine 演示视频" preload="auto"}')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制视频嵌入语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">一行命令极速嵌入 B 站 BV 号高清播放器、YouTube 视频或直链 MP4，自动自适应 16:9 比例与夜间模式。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>::bilibili[BV1GJ411x7h7]

::youtube[dQw4w9WgXcQ]

::artplayer&#123;src="https://example.com/video.mp4" title="演示视频"&#125;</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20">
      <div class="aspect-video w-full rounded-2xl bg-black/80 flex flex-col items-center justify-center text-white relative overflow-hidden group shadow-lg">
        <div class="absolute top-3 left-3 flex items-center gap-2 z-10">
          <span class="px-2 py-0.5 rounded-full bg-pink-500/90 text-[10px] font-bold">📺 哔哩哔哩 Bilibili</span>
          <span class="text-xs font-medium text-white/90">【高清实机】Shirine 响应式演示</span>
        </div>
        <div class="w-12 h-12 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-2xl group-hover:scale-110 group-hover:bg-primary transition-all">
          ▶
        </div>
        <div class="absolute bottom-2 left-3 right-3 flex items-center justify-between text-[10px] text-white/70">
          <span>02:18 / 04:35</span>
          <span>1080P 高清</span>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- 10. Audio Reader (NEW) -->
<div id="legacy-audio-reader" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🎧 有声朗读与音频播放器 (Audio Player & Reader)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':audio-reader[试听《口笛で愛は歌えない》音频片段]{src="/assets/audio/dazbee.mp3"}\n\n::audio[https://example.com/audio/demo.mp3]{title="心做し" artist="GUMI"}')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制音频语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持紧凑型行内有声语音朗读胶囊，以及带封面、歌名与声波指示器的标准音频播放卡片。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:audio-reader[试听《口笛で愛は歌えない》音频片段]&#123;src="https://example.com/audio.mp3"&#125;

::audio[https://example.com/audio.mp3]&#123;title="心做し" artist="GUMI"&#125;</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-3">
      <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-semibold hover:bg-primary/20 cursor-pointer transition-all">
        <span class="w-5 h-5 rounded-full bg-primary text-on-primary flex items-center justify-center text-[10px]">▶</span>
        <span>试听《口笛で愛は歌えない》音频片段</span>
        <span class="text-[10px] px-1.5 py-0.2 rounded-full bg-primary/20">⏱️ 03:42</span>
      </div>
      <div class="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 flex items-center gap-3 shadow-sm">
        <div class="w-10 h-10 rounded-xl bg-gradient-to-tr from-purple-500 to-pink-500 flex items-center justify-center text-white text-base font-bold shadow-sm">🎵</div>
        <div class="flex-1 min-w-0">
          <div class="text-xs font-bold text-[var(--on-surface)] truncate">心做し (Kokoronashi)</div>
          <div class="text-[10px] text-[var(--on-surface-variant)] truncate">GUMI ｜ 44.1kHz Hi-Res</div>
        </div>
        <div class="text-xs font-mono text-primary font-bold">01:24 / 04:30</div>
      </div>
    </div>
  </div>
</div>

<!-- 11. Spoiler Masks (NEW) -->
<div id="legacy-spoiler" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🙈 防剧透遮罩与黑幕效果 (Spoiler Blurs & Masks)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('::spoiler[这是一段防剧透遮罩文字，鼠标悬停或轻触即可揭晓真相！]\n\n也可以在正文中标记：真相往往是 ||大侦探自己才是真正的幕后推手||。')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制防剧透语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">用于动漫剧情点评、推理游戏解答或彩蛋提示，默认模糊黑幕遮蔽，悬停平滑展开。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>::spoiler[这是一段防剧透遮罩文字，鼠标悬停或轻触即可揭晓真相！]

真相往往是 ||大侦探自己才是真正的幕后推手||。</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览 (鼠标悬浮试看)：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 text-xs leading-relaxed">
      在剧情高潮阶段，
      <span class="inline-block px-2 py-0.5 rounded bg-zinc-800 text-zinc-800 hover:text-white hover:bg-zinc-700 select-none hover:select-text cursor-pointer transition-all duration-300 filter blur-[3px] hover:blur-0 mx-1">
        大反派其实一直在暗中保护主角团
      </span>
      的伏笔终于浮出水面！
    </div>
  </div>
</div>

<!-- 12. Field Group (NEW) -->
<div id="legacy-field-group" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>📋 结构化字段属性卡片组 (Field Cards & API Docs)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::: field-group\n\n::: field title\n@type string\n@required\n\n博文或页面的主标题，将渲染在文章卡片与顶部 AppBar 中。\n:::\n\n::: field draft\n@type boolean\n@default false\n@optional\n\n是否存为草稿。当设为 true 时，仅管理员登录后可见。\n:::\n\n::::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制字段卡片语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">专为编写技术设计文档、SDK 参数说明与 RESTful API 接口定制的参数属性卡片容器。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::: field-group

::: field title
@type string
@required

博文或页面的主标题，将渲染在文章卡片与顶部 AppBar 中。
:::

::: field draft
@type boolean
@default false
@optional

是否存为草稿。当设为 true 时，仅管理员登录后可见。
:::

::::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-3">
      <div class="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--outline-variant)]/25 space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="font-mono text-xs font-bold text-primary">title</span>
          <div class="flex items-center gap-1.5">
            <span class="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-mono text-[10px]">string</span>
            <span class="px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold text-[10px]">必填 required</span>
          </div>
        </div>
        <p class="text-xs text-[var(--on-surface-variant)]">博文或页面的主标题，将渲染在文章卡片与顶部 AppBar 中。</p>
      </div>
      <div class="p-3.5 rounded-2xl bg-[var(--surface)] border border-[var(--outline-variant)]/25 space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="font-mono text-xs font-bold text-primary">draft</span>
          <div class="flex items-center gap-1.5">
            <span class="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-mono text-[10px]">boolean</span>
            <span class="px-2 py-0.5 rounded-full bg-zinc-500/10 text-zinc-500 font-mono text-[10px]">默认 false</span>
          </div>
        </div>
        <p class="text-xs text-[var(--on-surface-variant)]">是否存为草稿。当设为 true 时，仅管理员登录后可见。</p>
      </div>
    </div>
  </div>
</div>

<!-- 13. Gallery & Image Grid (NEW) -->
<div id="legacy-gallery" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🖼️ 响应式画廊图集 (Responsive Image Gallery & Grid)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::gallery{cols=3}\n![二次元壁纸 1](/assets/images/banner/desktop/1.webp)\n![二次元壁纸 2](/assets/images/banner/mobile/1.webp)\n![二次元壁纸 3](/assets/images/demo-avatar.webp)\n:::\n\n:::image-grid{cols=2}\n![图 1](/assets/images/banner/desktop/1.webp)\n![图 2](/assets/images/banner/mobile/1.webp)\n:::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制画廊语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持 2 列或 3 列自适应响应式画廊网格，自动集成点击全屏高画质灯箱 Lightbox 预览。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::gallery&#123;cols=3&#125;
![示例 1](/assets/images/banner/desktop/1.webp)
![示例 2](/assets/images/banner/mobile/1.webp)
![示例 3](/assets/images/demo-avatar.webp)
:::

:::image-grid&#123;cols=2&#125;
![图 A](/assets/images/banner/desktop/1.webp)
![图 B](/assets/images/banner/mobile/1.webp)
:::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20">
      <div class="grid grid-cols-3 gap-3">
        <div class="aspect-video rounded-xl bg-gradient-to-tr from-sky-400 to-indigo-500 flex items-center justify-center text-white text-xs font-bold shadow-sm">
          🌸 图集 A
        </div>
        <div class="aspect-video rounded-xl bg-gradient-to-tr from-pink-400 to-rose-500 flex items-center justify-center text-white text-xs font-bold shadow-sm">
          ✨ 图集 B
        </div>
        <div class="aspect-video rounded-xl bg-gradient-to-tr from-amber-400 to-emerald-500 flex items-center justify-center text-white text-xs font-bold shadow-sm">
          🌊 图集 C
        </div>
      </div>
    </div>
  </div>
</div>

<!-- 14. Steps Flow -->
<div id="legacy-steps" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🪜 序号导轨步骤条 (Steps Flow)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::steps{title="部署流程"}\n1. **安装项目依赖**\n\n   在终端执行 `bun install` 安装所有必须的运行时模块。\n\n2. **配置环境变量**\n\n   根据 `.env.example` 填入 Cloudflare D1、R2 凭证与鉴权密钥。\n\n3. **执行发布构建**\n\n   运行 `bun run build` 生成生产就绪静态文件并推送到 Cloudflare Pages。\n:::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制步骤条语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">将有序列表渲染为 Material 3 Expressive 序号导轨流，适合撰写环境配置、安装教程与工作流。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::steps&#123;title="部署流程"&#125;
1. **安装项目依赖**
   在终端执行 `bun install` 安装所有模块。

2. **配置环境变量**
   填入 Cloudflare D1 与 R2 凭证。
:::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-4">
      <div class="flex gap-3">
        <div class="flex flex-col items-center">
          <div class="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shadow-sm">1</div>
          <div class="w-0.5 flex-1 bg-primary/30 my-1"></div>
        </div>
        <div class="pb-3 text-xs">
          <strong class="text-[var(--on-surface)] block mb-0.5">安装项目依赖</strong>
          <span class="text-[var(--on-surface-variant)]">执行 <code>bun install</code> 一键拉取所有包。</span>
        </div>
      </div>
      <div class="flex gap-3">
        <div class="flex flex-col items-center">
          <div class="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shadow-sm">2</div>
        </div>
        <div class="text-xs">
          <strong class="text-[var(--on-surface)] block mb-0.5">执行发布构建</strong>
          <span class="text-[var(--on-surface-variant)]">运行 <code>bun run build</code> 产生极速边缘构建包。</span>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- 15. File Tree -->
<div id="legacy-file-tree" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🌲 交互式目录树 (File Tree)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::file-tree{title="Shirine 源码目录结构" icon="colored"}\n- client/\n  - src/\n    - components/\n      - PostCard.astro\n      - Header.astro\n    - content/\n      - posts/ # 博客正文 Markdown\n    - styles/\n  - public/\n    - favicon.svg\n- server/\n  - src/\n    - routes/\n- wrangler.jsonc\n:::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制目录树语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">使用 Markdown 嵌套列表或代码围栏即可生成带多彩图标的可折叠项目目录树。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::file-tree&#123;title="Shirine 源码目录结构" icon="colored"&#125;
- client/
  - src/
- components/
  - PostCard.astro
- content/
  - posts/
- server/
:::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 font-mono text-xs space-y-1.5">
      <div class="text-amber-500 font-bold">📁 client/</div>
      <div class="pl-4 text-amber-500">📁 src/</div>
      <div class="pl-8 text-amber-500">📁 components/</div>
      <div class="pl-12 text-blue-500">📄 PostCard.astro</div>
      <div class="pl-8 text-amber-500">📁 content/posts/</div>
      <div class="text-amber-500 font-bold">📁 server/</div>
      <div class="pl-4 text-emerald-500">📄 wrangler.jsonc</div>
    </div>
  </div>
</div>

<!-- 16. Artplayer -->
<div id="legacy-artplayer" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🎥 Artplayer 现代化视频播放器 (Advanced Player)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('::artplayer{src="https://example.com/video/demo.mp4" title="Shirine 演示视频" preload="auto"}')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制 Artplayer 语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">Shirine 支持播放媒体库中的 R2 / S3 视频，通过站内受保护地址访问，支持画中画、倍速播放与全屏。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>::artplayer&#123;src="https://example.com/video/demo.mp4" title="Shirine 演示视频" preload="auto"&#125;</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20">
      <div class="aspect-video w-full rounded-2xl bg-zinc-900 border border-white/10 flex flex-col justify-between p-3 text-white shadow-md">
        <div class="flex items-center justify-between text-xs">
          <span class="font-bold flex items-center gap-1.5">🎬 Shirine 演示视频</span>
          <span class="text-[10px] bg-white/20 px-2 py-0.5 rounded">媒体库视频</span>
        </div>
        <div class="flex items-center justify-center">
          <div class="w-12 h-12 rounded-full bg-primary text-white flex items-center justify-center text-xl shadow-lg">▶</div>
        </div>
        <div class="space-y-1">
          <div class="w-full h-1 bg-white/20 rounded-full overflow-hidden">
            <div class="w-1/3 h-full bg-primary"></div>
          </div>
          <div class="flex justify-between text-[10px] text-white/60">
            <span>01:15 / 03:40</span>
            <span>1.0x ｜ 🔊 ｜ ⛶ 全屏</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- 17. GitHub Card -->
<div id="legacy-github" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🐙 GitHub 仓库卡片与生态集成 (GitHub Repo Card)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('::github{repo="yiran168/Shirine"}')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制 GitHub 卡片语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">一行代码自动拉取并渲染 GitHub 仓库信息、Star 星数、Fork 派生数与语言标记。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>::github&#123;repo="yiran168/Shirine"&#125;</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20">
      <div class="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 flex items-center justify-between shadow-sm">
        <div class="flex items-center gap-3">
          <span class="text-2xl">🐙</span>
          <div>
            <div class="text-xs font-bold text-primary">yiran168/Shirine</div>
            <div class="text-[11px] text-[var(--on-surface-variant)]">A Material 3 Expressive dynamic anime blog</div>
          </div>
        </div>
        <div class="flex items-center gap-2 text-xs">
          <span class="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold">⭐ Star</span>
          <span class="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold">🍴 Fork</span>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- 18. Marker Highlights -->
<div id="legacy-marker" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🏷️ 荧光笔高亮与悬浮术语注解 (Marker & Annotations)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('Shirine 采用了现代化 Material 3 动态取色算法 [+m3e]。\n\n[+m3e]:\n  Material 3 Expressive 设计规范，根据主色相自动生成全套对比度适配的色彩变量。\n\n==主题主色荧光标记==\n==错误警示标记=={.error}\n==实用技巧标记=={.tip}\n==第三强调色标记=={.tertiary}')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制高亮语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持 4 种语义的荧光笔高亮标注，以及鼠标悬停即刻弹出浮层解释的行内术语注解。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>==主题主色荧光标记==
==错误警示标记==&#123;.error&#125;
==实用技巧标记==&#123;.tip&#125;
==第三强调色标记==&#123;.tertiary&#125;</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 flex flex-wrap gap-2 text-xs">
      <span class="bg-primary/25 text-primary font-bold px-2 py-0.5 rounded">主题主色荧光标记</span>
      <span class="bg-rose-500/20 text-rose-600 dark:text-rose-400 font-bold px-2 py-0.5 rounded">错误警示标记</span>
      <span class="bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold px-2 py-0.5 rounded">实用技巧标记</span>
      <span class="bg-purple-500/20 text-purple-600 dark:text-purple-400 font-bold px-2 py-0.5 rounded">第三强调色标记</span>
    </div>
  </div>
</div>

<!-- 19. Accordion FAQ -->
<div id="legacy-accordion" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>❓ 手风琴问答组与同步代码选项卡 (Accordion & Option Groups)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::collapse[❓ 常见问题 1：如何选择多媒体上传的存储桶？]\n在系统设置的媒体存储桶中添加 R2 或 S3 配置；各上传入口可选择目标桶。文件通过受保护的站内地址访问，请保持存储桶私有。\n:::\n\n:::collapse[❓ 常见问题 2：为什么管理员无需输入密码或积分即可直读加密内容？]\nShirine 现已全面升级权限流：当检测到当前访客具有管理员身份时，SSR 端自动透传特权直出完整正文！\n:::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制问答语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">带有记忆能力的多选项卡，以及可自由折叠展开的手风琴问答列表。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::collapse[❓ 常见问题 1：如何选择多媒体上传的存储桶？]
在系统设置添加 R2 或 S3 存储，在上传入口选择目标桶。
:::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 space-y-2">
      <details class="p-3 rounded-xl bg-[var(--surface)] border border-[var(--outline-variant)]/20 text-xs">
        <summary class="font-bold text-[var(--on-surface)] cursor-pointer">❓ 如何选择多媒体上传的存储桶？</summary>
        <p class="mt-2 text-[var(--on-surface-variant)] border-t border-[var(--outline-variant)]/10 pt-2">在系统设置添加 R2 或 S3 存储，在上传入口选择目标桶；文件统一通过站内地址访问。</p>
      </details>
    </div>
  </div>
</div>

<!-- 20. Diff Trees -->
<div id="legacy-diff-tree" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🌳 代码架构与文件变更树 (Code Trees & Diff Trees)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::file-tree{title="Shirine 项目源码结构" icon="colored"}\n- src/\n  - components/\n    - ++ Header.svelte # 新增组件\n    - -- OldNav.svelte # 移除旧版导航\n    - PostCard.astro\n  - content/\n    - posts/\n- wrangler.jsonc\n:::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制代码树语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持使用 <code>++</code> 和 <code>--</code> 标注新增与删除的文件变更差异，自动附带文件类型专属色彩图标。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::file-tree&#123;title="Shirine 项目源码结构" icon="colored"&#125;
- src/
  - components/
- ++ Header.svelte # 新增组件
- -- OldNav.svelte # 移除旧版导航
- PostCard.astro
:::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 font-mono text-xs space-y-1">
      <div class="text-amber-500 font-bold">📁 src/components/</div>
      <div class="pl-4 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded font-semibold">+ Header.svelte (新增组件)</div>
      <div class="pl-4 text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded font-semibold line-through">- OldNav.svelte (移除旧版)</div>
      <div class="pl-4 text-[var(--on-surface-variant)] px-2 py-0.5">  PostCard.astro</div>
    </div>
  </div>
</div>

<!-- 21. Badges -->
<div id="legacy-badges" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🏷️ 徽章与胶囊标记 (Badges & Status Pills)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/20">M3E Release</span>\n<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">Active</span>\n<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">Pending</span>\n\n[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制徽章标记语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持原生 M3E 语义胶囊徽章以及 Shields.io 动态矢量徽章，用于展示版本、构建状态与技术栈标签。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>&lt;span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/20"&gt;M3E Release&lt;/span&gt;
&lt;span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"&gt;Active&lt;/span&gt;</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 flex flex-wrap gap-2 items-center">
      <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/25">
        <span class="w-2 h-2 rounded-full bg-primary animate-pulse"></span>
        M3E Release
      </span>
      <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
        <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
        Active
      </span>
      <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25">
        <span class="w-2 h-2 rounded-full bg-amber-500"></span>
        Pending
      </span>
    </div>
  </div>
</div>

<!-- 22. Abbreviations -->
<div id="legacy-abbr" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🔤 缩略语全名术语卡 (Abbreviations Glossary)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('Shirine 运用了先进的 AST 编译器与 M3E 设计规范，全面部署于 CF Pages 与 D1。\n\n*[AST]: Abstract Syntax Tree（抽象语法树）\n*[M3E]: Material 3 Expressive（谷歌最新动态设计标准）\n*[CF]: Cloudflare 全球边缘分发网络\n*[D1]: Cloudflare Serverless SQLite 分布式数据库')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制缩略语语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">Markdown 标准缩略语语法。在正文任意位置提及缩写词，读者鼠标悬浮即可展示全称与详细中文释义。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>Shirine 运用了先进的 AST 编译器与 M3E 设计规范，全面部署于 CF Pages 与 D1。

*[AST]: Abstract Syntax Tree（抽象语法树）
*[M3E]: Material 3 Expressive（谷歌最新动态设计标准）
*[CF]: Cloudflare 全球边缘分发网络
*[D1]: Cloudflare Serverless SQLite 分布式数据库</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 text-xs">
      Shirine 运用了先进的
      <abbr title="Abstract Syntax Tree（抽象语法树）" class="underline decoration-dotted decoration-primary cursor-help font-semibold text-primary">AST</abbr>
      编译器与
      <abbr title="Material 3 Expressive（谷歌最新动态设计标准）" class="underline decoration-dotted decoration-primary cursor-help font-semibold text-primary">M3E</abbr>
      设计规范，全面部署于
      <abbr title="Cloudflare 全球边缘分发网络" class="underline decoration-dotted decoration-primary cursor-help font-semibold text-primary">CF</abbr>
      Pages 与
      <abbr title="Cloudflare Serverless SQLite 分布式数据库" class="underline decoration-dotted decoration-primary cursor-help font-semibold text-primary">D1</abbr>。
    </div>
  </div>
</div>

<!-- 23. AcFun Video Directive -->
<div id="legacy-acfun" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>📺 AcFun 弹幕视频嵌入 (AcFun Directive)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('::acfun[ac40671391]\n\n::acfun{acid="ac40671391" p=1}')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制 AcFun 语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持短语法与属性语法。填入 A站视频稿件号（如 ac40671391），自动嵌入自适应 16:9 高清播放器。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>::acfun[ac40671391]

::acfun&#123;acid="ac40671391" p=1&#125;</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 flex flex-col items-center justify-center p-6 text-center space-y-2 text-xs">
      <span class="text-2xl">📺</span>
      <span class="font-bold text-[var(--on-surface)]">AcFun 高清弹幕播放器已挂载</span>
      <span class="text-[11px] text-[var(--on-surface-variant)] font-mono">acid: ac40671391 | 比例: 16:9 | 沙箱安全隔离</span>
    </div>
  </div>
</div>

<!-- 24. Markdown Includes Directive -->
<div id="legacy-includes" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>📥 文件片段复用与模块引入 (Markdown Includes)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('::include{file="./snippets/license-notice.md"}\n\n::include{file="./common/author-card.md"}')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制 Include 语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">将通用博文片段、免责声明或公用通知抽离为独立 Markdown 文件，在多篇文章中无缝引用与编译合并。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>::include&#123;file="./snippets/license-notice.md"&#125;

::include&#123;file="./common/author-card.md"&#125;</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)] border-l-4 border-l-primary/80">
      <div class="font-bold text-[var(--on-surface)] mb-1">📄 引入片段：./snippets/license-notice.md</div>
      <p>本文采用 CC BY-NC-SA 4.0 国际许可协议。转载请注明来自 Shirine 博客站点与原文链接。</p>
    </div>
  </div>
</div>

<!-- 25. GitHub Flavored Callout Alerts -->
<div id="legacy-alerts" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🚨 GFM 经典告警调用块 (Callout Alerts)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('> [!NOTE]\n> 这里是一条常规注释信息。\n\n> [!TIP]\n> 这里是一条操作小贴士与实用技巧。\n\n> [!IMPORTANT]\n> 这里是执行前必须阅读的关键信息。\n\n> [!WARNING]\n> 警告：此操作可能导致数据库或配置重置！\n\n> [!CAUTION]\n> 极高风险警示：严禁泄露密钥与管理员密码。')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制 GFM 告警块
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">完全兼容 GitHub / Obsidian 原生语法，5 种语义等级（NOTE / TIP / IMPORTANT / WARNING / CAUTION）高亮呈现。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>> [!NOTE]
> 这里是一条常规注释信息。

> [!TIP]
> 这里是一条操作小贴士与实用技巧。

> [!WARNING]
> 警告：此操作可能导致配置重置！</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="space-y-2 text-xs">
      <div class="p-3 rounded-xl bg-blue-500/10 border-l-4 border-l-blue-500 text-blue-900 dark:text-blue-200">
        <div class="font-bold flex items-center gap-1.5 mb-1">ℹ️ NOTE</div>
        <div>这里是一条常规注释信息。</div>
      </div>
      <div class="p-3 rounded-xl bg-emerald-500/10 border-l-4 border-l-emerald-500 text-emerald-900 dark:text-emerald-200">
        <div class="font-bold flex items-center gap-1.5 mb-1">💡 TIP</div>
        <div>这里是一条操作小贴士与实用技巧。</div>
      </div>
      <div class="p-3 rounded-xl bg-amber-500/10 border-l-4 border-l-amber-500 text-amber-900 dark:text-amber-200">
        <div class="font-bold flex items-center gap-1.5 mb-1">⚠️ WARNING</div>
        <div>警告：此操作可能导致配置重置！</div>
      </div>
    </div>
  </div>
</div>

<!-- 26. Advanced Mermaid Diagrams -->
<div id="legacy-mermaid-advanced" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>📊 高级 Mermaid 时序图与甘特图 (Advanced Diagrams)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('```mermaid\nsequenceDiagram\n    autonumber\n    actor Visitor as 访客客户端\n    participant Pages as CF Pages (Astro SSR)\n    participant Worker as CF Worker (API)\n    participant D1 as D1 数据库\n\n    Visitor->>Pages: 发起博文页面请求\n    Pages->>Worker: GET /api/posts/:slug\n    Worker->>D1: 查询并原子校验权限\n    D1-->>Worker: 返回文章详情与解锁态\n    Worker-->>Pages: 响应 JSON 实体\n    Pages-->>Visitor: 渲染 M3E 唯美界面\n```')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制高级时序图
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">支持 sequenceDiagram、gantt、pie、classDiagram 与 stateDiagram，结合全站配色自适应深浅色模式。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>```mermaid
sequenceDiagram
autonumber
actor Visitor as 访客
participant Pages as 前端 Pages
participant Worker as 后端 Worker
participant D1 as D1 数据库

Visitor-&gt;&gt;Pages: 请求博文详情
Pages-&gt;&gt;Worker: 调用 API
Worker-&gt;&gt;D1: 检索文章与权限
D1--&gt;&gt;Worker: 返回数据
Worker--&gt;&gt;Pages: 传输 JSON
Pages--&gt;&gt;Visitor: 呈现页面
```</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 text-xs font-mono flex flex-col items-center py-4 space-y-2">
      <div class="flex items-center gap-4 text-[var(--on-surface)] font-bold">
        <span class="px-2 py-1 bg-primary/10 rounded">访客</span>
        <span>───(1) 请求博文───▶</span>
        <span class="px-2 py-1 bg-primary/10 rounded">Astro SSR</span>
        <span>───(2) 调用 API───▶</span>
        <span class="px-2 py-1 bg-primary/10 rounded">D1 数据库</span>
      </div>
    </div>
  </div>
</div>

<!-- 27. Collapsible Admonitions Details -->
<div id="legacy-admonition-details" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>📦 可折叠警告提示块 (Admonition Details)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard(':::note? 点击展开详细原理说明\n这里是默认收起的详细解析内容。\n- 支持多行排版\n- 支持嵌入代码或列表\n:::\n\n:::warning? 风险排查自检清单\n1. 检查环境变量配置\n2. 验证 D1 数据库迁移\n:::')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制折叠警告块
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">在 Admonition 语法类型后追加问号 <code>?</code>，即可创建带标题折叠手风琴交互的提示块，默认处于折叠状态。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>:::note? 点击展开详细原理说明
这里是默认收起的详细解析内容。
- 支持多行排版
- 支持嵌入代码或列表
:::

:::warning? 风险排查自检清单
1. 检查环境变量配置
2. 验证 D1 数据库迁移
:::</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <details class="p-3 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 text-xs">
      <summary class="font-bold text-primary cursor-pointer select-none">▶ 💡 详细原理说明（点击展开）</summary>
      <p class="mt-2 text-[var(--on-surface-variant)] pl-4 border-l border-primary/30">折叠提示块由 Material 3 动效支持平滑展开收起，完美适配移动端长篇文档阅览。</p>
    </details>
  </div>
</div>

<!-- 28. Image Presentation & Aspect Ratios -->
<div id="legacy-image-presentation" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm space-y-4">
  <div class="flex items-center justify-between pb-2 border-b border-[var(--outline-variant)]/15">
    <h2 class="text-base font-bold flex items-center gap-2">
      <span>🖼️ 单图排版比例与灯箱展示 (Image Presentation)</span>
    </h2>
    <button
      type="button"
      onclick={() => copyToClipboard('![封面预览 w-80% aspect-16-9 shadow-xl rounded-2xl center](./banner.webp "精选风景壁纸")\n\n![正方形细节 w-50% aspect-1-1](./avatar.webp "正方形头像特写")')}
      class="px-3 py-1 rounded-lg border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-xs text-primary font-medium transition-colors"
    >
      📋 复制图片排版语法
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)]">在图片描述中直接通过类名控制宽度（w-50%、w-80%）、固定比例（aspect-16-9、aspect-1-1）、阴影与居中对齐，点击自动唤起灯箱。</p>
  <pre class="p-4 rounded-2xl bg-[var(--surface-container-low)] text-xs font-mono overflow-x-auto text-[var(--on-surface)] leading-relaxed"><code>![封面预览 w-80% aspect-16-9 shadow-xl center](./banner.webp "精选壁纸")

![正方形细节 w-50% aspect-1-1](./avatar.webp "正方形特写")</code></pre>
  <div class="pt-2">
    <div class="text-[11px] font-semibold text-[var(--on-surface-variant)] mb-2 flex items-center gap-1.5">
      <span>👁️ 效果预览：</span>
    </div>
    <div class="p-4 rounded-2xl bg-[var(--surface-container-lowest)] border border-[var(--outline-variant)]/20 flex flex-col items-center gap-2 text-xs">
      <div class="w-48 aspect-video rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary font-bold">
        🖼️ 16:9 自适应容器
      </div>
      <span class="text-[10px] text-[var(--on-surface-variant)] italic">▲ 精选壁纸 (带阴影与灯箱手势放大)</span>
    </div>
  </div>
</div>
</div>

<style>
  .legacy-examples { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; overflow-wrap: anywhere; }
  .legacy-examples > div { padding: clamp(.9rem, 3vw, 1.5rem); min-width: 0; }
  .legacy-examples > div > div:first-child { flex-wrap: wrap; gap: .5rem; }
  h2 { min-width: 0; }
  pre { max-width: 100%; white-space: pre; overflow-x: auto; }
  button { min-height: 44px; }
  @media (max-width: 680px) {
    .legacy-examples > div > div:last-child { overflow-x: auto; }
    .legacy-examples > div > div:first-child button { width: 100%; }
  }
</style>
