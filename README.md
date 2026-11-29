# CUMT 公选课备考平台

基于 **Next.js + TypeScript** 前端与 **Java 21 + Spring Boot 3.4 + PostgreSQL** 后端构建的公选课刷题与备考社区平台。

## 使用 Docker Compose 启动（推荐）

镜像已发布到 Docker Hub：
- 后端：`peidongxu/cumt-gongxuan-backend:latest`
- 前端：`peidongxu/cumt-gongxuan-frontend:latest`

### 1. 准备配置与题库目录

```bash
cp .env.example .env
mkdir -p data/question-banks
```

修改 `.env` 中的 `DB_PASS`、`AUTH_SECRET` 等配置，将题库索引 `index.json` 和 `<slug>.json` 放到 `data/question-banks/` 目录下（如使用考场查询，可将排考文件放到 `data/exam-schedule.json`）。

### 2. 启动整套服务

```bash
docker compose pull
docker compose up -d
```

启动后访问 `http://localhost:8080`（可通过 `.env` 中的 `APP_PORT` 修改端口）。如需从本地源码构建镜像，运行 `docker compose up -d --build`。

---

## 本地源码运行

### 环境要求
- Node.js 22+
- JDK 21+ & Maven 3.6+
- PostgreSQL 14+

### 1. 启动 Java 后端（默认 `127.0.0.1:3091`）

创建 PostgreSQL 数据库并配置 `.env` 后运行：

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

### 2. 启动前端（默认 `http://localhost:3000`）

```bash
npm install
npm run dev
```

生产构建与启动：

```bash
npm run build
npm run start
```

反向代理配置可参考 `deploy/nginx.conf`（将 `/api/ai/` 转发到 Java 后端并关闭 `/api/ai/events` 缓冲以支持 SSE）。

## 目录结构

```text
├── app/                     # Next.js 页面与全局样式
├── components/              # 刷题、背诵、评论、私信、管理后台等组件
├── lib/                     # 课程目录匹配、URL 状态、SSE、热力图工具
├── public/                  # 图标与自托管字体
├── deploy/                  # Nginx 反向代理配置
├── services/java-backend/   # Java 21 + Spring Boot 3.4 后端工程
├── Dockerfile               # 前端镜像构建文件
└── docker-compose.yml       # 全栈一键部署编排
```
