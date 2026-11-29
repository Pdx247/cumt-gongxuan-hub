package cn.cumt.gongxuan.service;

import cn.cumt.gongxuan.realtime.LiveEventHub;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

@Service
public class NotificationService {
    private final JdbcTemplate jdbc;
    private final LiveEventHub events;

    public NotificationService(JdbcTemplate jdbc, LiveEventHub events) {
        this.jdbc = jdbc;
        this.events = events;
    }

    public void notifyUser(
            String recipientId,
            String actorId,
            String actorName,
            String type,
            String title,
            String body,
            String link
    ) {
        if (recipientId == null || recipientId.isBlank() || recipientId.equals(actorId)) {
            return;
        }
        String id = UUID.randomUUID().toString();
        String now = Instant.now().toString();
        String snippet = body == null ? "" : (body.length() > 160 ? body.substring(0, 160) : body);
        jdbc.update(
                """
                INSERT INTO user_notifications (id, recipient_id, actor_id, actor_name, type, title, body, link, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                id, recipientId, actorId, actorName, type, title, snippet, link != null ? link : "", now
        );
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("id", id);
        payload.put("type", type);
        payload.put("title", title);
        payload.put("body", snippet);
        payload.put("link", link != null ? link : "");
        payload.put("actorId", actorId);
        payload.put("actorName", actorName);
        payload.put("createdAt", now);
        events.sendToUser(recipientId, "notification", payload);
    }
}
