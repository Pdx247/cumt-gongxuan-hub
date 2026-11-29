FROM --platform=$BUILDPLATFORM maven:3.9-eclipse-temurin-21 AS builder
WORKDIR /build
COPY pom.xml .
RUN mvn -B dependency:go-offline
COPY src ./src
RUN mvn -B package -DskipTests

FROM eclipse-temurin:21-jre-alpine AS runner
WORKDIR /app

RUN addgroup --system --gid 1001 app \
 && adduser --system --uid 1001 -G app app \
 && mkdir -p /data/question-banks \
 && chown -R app:app /app /data

COPY --from=builder --chown=app:app /build/target/gongxuan-java-backend-*.jar /app/app.jar

ENV HOST=0.0.0.0
ENV PORT=3091
ENV QUESTION_DATA_DIR=/data
ENV EXAM_SCHEDULE_FILE=/data/exam-schedule.json
ENV JAVA_OPTS="-Xms128m -Xmx384m"

USER app
EXPOSE 3091
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
