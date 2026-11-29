# CUMT 公选课备考平台

基于 **Next.js + TypeScript** 前端与 **Java 21 + Spring Boot 3.4 + PostgreSQL** 后端构建的公选课刷题与备考社区平台。

## 环境要求

- Node.js 22+
- JDK 21+ & Maven 3.6+
- PostgreSQL 14+

## 快速启动

### 1. 准备数据库与环境变量

创建 PostgreSQL 数据库（如 `gongxuan_beikao`），复制 `.env.example` 为 `.env` 并修改数据库连接与 `AUTH_SECRET`：

```bash
cp .env.example .env
```

### 2. 准备题库数据目录

在 `QUESTION_DATA_DIR/question-banks/`（默认 `./data/question-banks/`）下放入题库索引 `index.json` 和对应的 `<slug>.json` 文件。若需使用考场查询，可将排考 JSON 放到 `EXAM_SCHEDULE_FILE` 指定路径。

### 3. 启动 Java 后端（默认 `127.0.0.1:3091`）

```bash
set -a && source .env && set +a
cd services/java-backend
mvn clean package -DskipTests
java -Xms128m -Xmx384m -jar target/gongxuan-java-backend-0.1.0-SNAPSHOT.jar
```

首次启动会自动执行 `services/java-backend/src/main/resources/schema.sql` 建表。

运行后端集成测试：

```bash
cd services/java-backend
DB_URL="jdbc:postgresql://127.0.0.1:5432/gongxuan_test" \
DB_USER="gongxuan_test" \
DB_PASS="your-test-password" \
mvn test
```

### 4. 启动前端

```bash
npm install
npm run dev
```

生产构建与启动：

```bash
npm run build
npm run start
```

部署时使用 Nginx 或反向代理将 `/api/ai/` 转发到 Java 后端（例如 `http://127.0.0.1:3091/`），并关闭 `/api/ai/events` 的代理缓冲以支持 SSE 实时推送。

## 目录结构

```text
├── app/                     # Next.js 页面与全局样式
├── components/              # 刷题、背诵、评论、私信、管理后台等组件
├── lib/                     # 课程目录匹配、URL 状态、SSE、热力图工具
├── public/                  # 图标与自托管字体
├── scripts/                 # 前端构建脚本
└── services/java-backend/   # Java 21 + Spring Boot 3.4 后端工程
```
