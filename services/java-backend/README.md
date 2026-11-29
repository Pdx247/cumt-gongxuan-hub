# Gongxuanke Java Backend (Spring Boot 3.4 / Java 21)

CUMT 公选课备考平台的 **Java 21 + Spring Boot 3.4** 后端实现，基于 PostgreSQL + Spring JDBC + BouncyCastle SCrypt + SSE 实时推送。

## 环境要求
- JDK 21+
- Maven 3.6+
- PostgreSQL 14+

## 快速启动
```bash
export DB_URL="jdbc:postgresql://127.0.0.1:5432/gongxuan_beikao"
export DB_USER="gongxuan_app"
export DB_PASS="your-db-password"
export AUTH_SECRET="your-random-secret"
export QUESTION_DATA_DIR="./data"
export SUPER_ADMIN_EMAILS="admin@example.com"

mvn clean package
java -Xms128m -Xmx384m -jar target/gongxuan-java-backend-0.1.0-SNAPSHOT.jar
```

## 运行集成测试
```bash
DB_URL="jdbc:postgresql://127.0.0.1:5432/gongxuan_test" \
DB_USER="gongxuan_test" \
DB_PASS="your-test-password" \
mvn test
```
