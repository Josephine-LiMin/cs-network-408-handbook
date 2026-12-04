# 408考研 计算机网络零基础学习手册 · 计算机网络历年真题按知识点分类 全量交互学习与云端刷题平台

> 🌐 **在线访问地址（Cloudflare Pages）**：`https://network-handbook.pages.dev/`

本 Web 应用基于《计算机网络零基础学习手册》构建，严格保留了全部 **10 章**、**51 个知识点小节**、**2009—2026 年全部 144 道 408 统考选择题真题**、**LaTeX 数学公式**、**Mermaid 流程图**与**4 大速查附录**，实现「先学知识点，再一页一题刷真题」。

---

## ✨ 核心功能

1. **先学知识点，再刷对应真题**：
   - 每个知识点小节支持标题折叠、目录跳转、LaTeX 公式与 Mermaid 图表渲染。
   - 支持逐节标记「已完成 / 未完成」，每节底部直接关联本节对应的历年真题入口。
2. **一页一题全键盘极速答题**：
   - `A`/`B`/`C`/`D`（或 `1`/`2`/`3`/`4`）选中选项，呈现明确视觉高亮；
   - 按 `Enter` 提交答案（未选选项时不跳过并给出提醒），显示正误反馈、正确答案与详细解析；
   - 再次按 `Enter` 自动进入下一题；`←`/`→` 切换上下题；在笔记框、搜索框打字时自动屏蔽快捷键。
3. **实时答题卡与精确统计**：
   - 右侧独立答题卡（窄屏可弹出），实时以灰色（未做）、绿色（正确）、红色（错误）、高亮边框（当前题）、琥珀圆点（曾经答错）标记每道题；点击题号毫秒级直达。
   - 正确率严格按照「已提交题目数」作分母，不把未完成题目计入分母。
4. **独立错题管理中心**：
   - 每道题独立保存作答状态、最近答案、作答次数、最近作答时间及**永久保留的「曾经答错」标识**；
   - 支持筛选「尚未订正」与「全部历史错题」，支持一键开启“只练错题”或跳回原章节题目。
5. **双模云端存档（GitHub Gist + Cloudflare D1）**：
   - **GitHub Gist (GIS) 云存档**：纯前端无服务器即可跨设备同步（用户填写自己的 `gist` 权限 PAT 与 Gist ID，仅存于本地浏览器，绝不硬编码在源码中）。
   - **Cloudflare Pages + D1 账号同步**：内置 `functions/api/*` 后端接口与 `schema.sql`，支持多账号注册/登录（PBKDF2-SHA256 盐值加密 + 会话隔离）与 D1 数据库双向冲突合并。

---

## 🚀 部署指南

### 方式一：Cloudflare Pages 静态部署 + GitHub Gist (GIS) 云同步（推荐新手，1 分钟上线）

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) $\rightarrow$ **Workers & Pages** $\rightarrow$ **Create** $\rightarrow$ **Pages** $\rightarrow$ **Connect to Git**（关联本 GitHub 仓库，构建输出目录保持根目录 `.`，构建命令留空）或直接 **Upload assets** 上传文件夹；
2. 部署成功后即可获得专属 `.pages.dev` 在线访问地址；
3. 打开网页点击右上角 **☁️ 云同步** $\rightarrow$ **GitHub Gist (GIS) 云存档**，填入您自己生成的含 `gist` 权限的 GitHub Token，点击 **上传 / 合并到 Gist** 即可生成私有 Gist ID；在手机/其他电脑填入同一 Token 和 Gist ID 即可跨设备同步全部章节与真题进度。

### 方式二：Cloudflare Pages + D1 完整账号云端持久化部署

若希望使用独立账号密码登录并将学习进度存入 Cloudflare D1 关系数据库：

```bash
# 1. 安装并登录 Wrangler CLI
npm install -g wrangler
wrangler login

# 2. 进入项目目录并创建 D1 数据库
cd network_handbook_web
wrangler d1 create network_handbook_db

# 3. 将输出的 database_id 填入 wrangler.toml 的 [[d1_databases]] 中
# 4. 初始化线上 D1 表结构
wrangler d1 execute network_handbook_db --remote --file=./schema.sql

# 5. 部署到 Cloudflare Pages（自动部署前端与 functions/api/* 后端接口）
wrangler pages deploy . --project-name=network-handbook-study
```

> 提示：如果通过 GitHub 仓库连接 Cloudflare Pages 自动部署，请在 Cloudflare Pages 控制台 **Settings $\rightarrow$ Functions $\rightarrow$ D1 database bindings** 中添加变量名为 `DB` 的 D1 数据库绑定，指向 `network_handbook_db`。

---

## 🙏 致谢与版权声明（Credits & Disclaimer）

- **真题来源**：题目内容源自全国硕士研究生统一考试计算机学科专业基础综合（408）历年公开真题。
- **特别致谢**：本项目中的真题重绘配图（`assets/` 目录下的题目插图）及部分真题原始解析参考引用自开源项目 **[408-zhenti](https://solitaryjune.github.io/408-zhenti/)**（GitHub 仓库：[SolitaryJune/408-zhenti](https://github.com/SolitaryJune/408-zhenti)），在此向原作者表示诚挚感谢！
- **侵权与版权声明**：本项目仅用于个人复习学习与技术交流分享，无任何商业用途。如涉及任何版权或侵权问题，请通过 GitHub Issue 联系仓库作者，本人将在核实后第一时间删除或修改相关内容。
