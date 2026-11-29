# CUMT 公选课备考平台（Java 后端版）

基于 **Next.js / React + TypeScript** 前端与 **Java 21 + Spring Boot 3.4 + PostgreSQL** 后端构建的高校公选课备考刷题社区平台。

> **开源脱敏说明**：本仓库仅包含完整前后端源代码与示例配置，**不包含任何真实题库数据、考场数据、用户数据、服务器凭据或个人收款码**。

## 核心功能
- **多模式刷题与背诵**：顺序练习、随机练习、模拟考试、顺序浏览背诵（直接看答案 / 只看正确项 / 遮挡自测）、抽卡片间隔背诵、题目分类与题库排行榜。
- **主页多维筛选 & URL 状态驱动**：支持按 2024 级培养方案归属、红黑榜、学分、班型、学院、关键词检索，全站页面、筛选与刷题视图均由 URL 驱动，支持浏览器精确前进/返回。
- **社区互动与实时推送**：Markdown + KaTeX 数学公式渲染、Reddit 风格多级嵌套评论树与赞踩投票、课程红黑榜、Issue 勘误区、站内通知与 1v1 私信、全站 SSE（`/events`）实时推送。
- **学号认证与个人主页**：CUMT `@cumt.edu.cn` 学号实名认证、考场查询与考试题库自动置顶、刷题热力图与贡献等级体系。
- **管理后台**：全站滚动公告编辑、用户角色与封禁管理、外观皮肤切换。

## 目录结构
```text
├── app/                     # Next.js App Router 页面与样式
├── components/              # 前端业务组件（刷题、背诵、评论树、私信、后台等）
├── lib/                     # 工具库（课程匹配、URL 状态、SSE、热力图等）
├── public/                  # 静态图标与自托管字体
├── scripts/                 # 前端构建脚本
└── services/java-backend/   # Java 21 + Spring Boot 3.4 后端工程
```

## 快速开始

### 1. 配置环境变量
复制 `.env.example` 为 `.env` 并填写本地 PostgreSQL 连接信息与随机 `AUTH_SECRET`。

### 2. 启动 Java 后端（默认 `127.0.0.1:3091`）
```bash
cd services/java-backend
mvn clean package
java -Xms128m -Xmx384m -jar target/gongxuan-java-backend-0.1.0-SNAPSHOT.jar
```
后端启动时会自动通过 `src/main/resources/schema.sql` 初始化 25 张 PostgreSQL 表。将你的题库 `index.json` 与 `<slug>.json` 放入 `QUESTION_DATA_DIR/question-banks/` 即可加载。

### 3. 启动前端
将前端反向代理 `/api/ai/` 指向 Java 后端端口（如 `127.0.0.1:3091`），然后运行：
```bash
npm install
npm run dev
```
