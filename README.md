# CUMT 公选课备考平台

基于 **Next.js + TypeScript** 前端与 **Java 21 + Spring Boot 3.4 + PostgreSQL** 后端构建的公选课刷题与备考社区平台。

## Docker 启动教程（推荐）

镜像已发布到 Docker Hub：

| 组件 | 镜像地址 | 架构 |
| :--- | :--- | :--- |
| Java 后端 | [`peidongxu/cumt-gongxuan-backend:latest`](https://hub.docker.com/r/peidongxu/cumt-gongxuan-backend) | `linux/amd64`, `linux/arm64` |
| Next.js 前端 | [`peidongxu/cumt-gongxuan-frontend:latest`](https://hub.docker.com/r/peidongxu/cumt-gongxuan-frontend) | `linux/amd64` |

### 方式一：Docker Compose 一键启动全栈（前端 + Java 后端 + PostgreSQL + Nginx）

**环境要求**：Docker 20.10+、Docker Compose v2（`docker compose version` 可用）。

#### 1. 克隆仓库并准备环境变量

```bash
git clone https://github.com/Pdx247/cumt-gongxuan-hub.git
cd cumt-gongxuan-hub
cp .env.example .env
```

编辑 `.env`，至少修改以下常用项：

| 变量 | 说明 | 示例 |
| :--- | :--- | :--- |
| `APP_PORT` | 对外访问端口 | `8080` |
| `DB_PASS` | PostgreSQL 数据库密码 | 自定义强密码 |
| `AUTH_SECRET` | 登录会话签名密钥（建议用 `openssl rand -hex 32` 生成） | 随机 64 位十六进制字符串 |
| `SUPER_ADMIN_EMAILS` | 超级管理员邮箱（多个用逗号分隔） | `admin@example.com` |
| `COOKIE_SECURE` | 使用 HTTPS 时设为 `true`，本地 HTTP 访问设为 `false` | `false` |

#### 2. 准备题库目录

```bash
mkdir -p data/question-banks
```

将题库索引 `index.json` 和对应题库 `<slug>.json` 放入 `data/question-banks/`。如需使用考场查询功能，将排考文件放到 `data/exam-schedule.json`。

#### 3. 拉取镜像并启动

```bash
docker compose pull
docker compose up -d
```

首次启动时 Java 后端会自动在 PostgreSQL 中初始化全部数据表。启动后检查服务状态：

```bash
docker compose ps
curl http://localhost:8080/api/ai/health
```

看到健康检查返回 `ok` 后，浏览器打开 `http://localhost:8080` 即可使用。

#### 常用维护命令

```bash
# 查看实时日志
docker compose logs -f backend frontend

# 更新到 Docker Hub 最新镜像并重启
docker compose pull && docker compose up -d

# 修改源码后从本地重新构建并启动
docker compose up -d --build

# 停止并移除容器（保留数据库卷 pg_data）
docker compose down
```

---

### 方式二：单独使用 `docker run` 运行（已有 PostgreSQL / Nginx 时）

#### 启动 Java 后端

```bash
docker run -d --name gongxuan-backend --restart unless-stopped \
  -p 3091:3091 \
  -v "$(pwd)/data:/data" \
  -e DB_URL="jdbc:postgresql://<数据库地址>:5432/gongxuan_beikao" \
  -e DB_USER="gongxuan_app" \
  -e DB_PASS="your-db-password" \
  -e AUTH_SECRET="your-random-secret" \
  -e SUPER_ADMIN_EMAILS="admin@example.com" \
  peidongxu/cumt-gongxuan-backend:latest
```

#### 启动前端

```bash
docker run -d --name gongxuan-frontend --restart unless-stopped \
  -p 3000:3000 \
  peidongxu/cumt-gongxuan-frontend:latest
```

在现有 Nginx 中参考 `deploy/nginx.conf` 将 `/api/ai/` 反代到 `127.0.0.1:3091`（并关闭 `/api/ai/events` 的代理缓冲以支持 SSE），其余路径反代到 `127.0.0.1:3000`。

---

## 本地源码运行

### 环境要求
- Node.js 22+
- JDK 21+ & Maven 3.6+
- PostgreSQL 14+

### 1. 启动 Java 后端（默认 `127.0.0.1:3091`）

```bash
cp .env.example .env
set -a && source .env && set +a
cd services/java-backend
mvn clean package -DskipTests
java -Xms128m -Xmx384m -jar target/gongxuan-java-backend-0.1.0-SNAPSHOT.jar
```

运行后端集成测试：

```bash
cd services/java-backend
DB_URL="jdbc:postgresql://127.0.0.1:5432/gongxuan_test" \
DB_USER="gongxuan_test" \
DB_PASS="your-test-password" \
mvn test
```

在课程分配的 IP 环境中，可用[连通性测试脚本](services/java-backend/src/test/network/assigned-ip-smoke.sh)检查跨网段访问，用[浏览器测试脚本](services/java-backend/src/test/network/assigned-ip-browser.cjs)验证答题、模考交卷和 Issue 查询。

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
