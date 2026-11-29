package cn.cumt.gongxuan.controller;

import cn.cumt.gongxuan.config.ApiException;
import cn.cumt.gongxuan.realtime.LiveEventHub;
import cn.cumt.gongxuan.security.SessionAuthService;
import cn.cumt.gongxuan.security.UserRecord;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.*;

@RestController
public class MessagingController {
    private final JdbcTemplate jdbc;
    private final SessionAuthService auth;
    private final LiveEventHub events;

    public MessagingController(JdbcTemplate jdbc, SessionAuthService auth, LiveEventHub events) {
        this.jdbc = jdbc;
        this.auth = auth;
        this.events = events;
    }

    @GetMapping("/messages/unread-count")
    public Map<String, Object> unreadCount(HttpServletRequest request) {
        UserRecord user = auth.requireSignedIn(request);
        Integer notif = jdbc.queryForObject(
                "SELECT COUNT(*)::int FROM user_notifications WHERE recipient_id = ? AND read_at IS NULL",
                Integer.class, user.id
        );
        Integer dm = jdbc.queryForObject(
                "SELECT COUNT(*)::int FROM direct_messages WHERE recipient_id = ? AND read_at IS NULL",
                Integer.class, user.id
        );
        int n = notif != null ? notif : 0;
        int d = dm != null ? dm : 0;
        return Map.of("notificationUnread", n, "dmUnread", d, "totalUnread", n + d);
    }

    @GetMapping("/notifications")
    public Map<String, Object> listNotifications(
            HttpServletRequest request,
            @RequestParam(defaultValue = "40") int limit,
            @RequestParam(defaultValue = "0") long before
    ) {
        UserRecord user = auth.requireSignedIn(request);
        int safeLimit = Math.max(1, Math.min(100, limit));
        String sql = before > 0
                ? "SELECT * FROM user_notifications WHERE recipient_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?"
                : "SELECT * FROM user_notifications WHERE recipient_id = ? ORDER BY seq DESC LIMIT ?";
        Object[] args = before > 0
                ? new Object[]{user.id, before, safeLimit + 1}
                : new Object[]{user.id, safeLimit + 1};

        List<Map<String, Object>> rows = jdbc.query(sql, (rs, rn) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("seq", rs.getLong("seq"));
            m.put("id", rs.getString("id"));
            m.put("actorId", rs.getString("actor_id"));
            m.put("actorName", rs.getString("actor_name"));
            m.put("type", rs.getString("type"));
            m.put("title", rs.getString("title"));
            m.put("body", rs.getString("body"));
            m.put("link", rs.getString("link"));
            m.put("readAt", rs.getString("read_at"));
            m.put("createdAt", rs.getString("created_at"));
            return m;
        }, args);

        boolean hasMore = rows.size() > safeLimit;
        if (hasMore) rows = rows.subList(0, safeLimit);
        Long nextCursor = hasMore && !rows.isEmpty() ? (Long) rows.get(rows.size() - 1).get("seq") : null;
        Integer unread = jdbc.queryForObject(
                "SELECT COUNT(*)::int FROM user_notifications WHERE recipient_id = ? AND read_at IS NULL",
                Integer.class, user.id
        );
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", rows);
        out.put("unreadCount", unread != null ? unread : 0);
        out.put("hasMore", hasMore);
        out.put("nextCursor", nextCursor);
        return out;
    }

    @PostMapping("/notifications/read")
    public Map<String, Object> markNotificationsRead(HttpServletRequest request, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        String now = Instant.now().toString();
        if (Boolean.TRUE.equals(body.get("all"))) {
            jdbc.update("UPDATE user_notifications SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL", now, user.id);
        } else if (body.get("ids") instanceof List<?> ids) {
            for (Object id : ids) {
                if (id != null) {
                    jdbc.update(
                            "UPDATE user_notifications SET read_at = ? WHERE recipient_id = ? AND id = ? AND read_at IS NULL",
                            now, user.id, String.valueOf(id)
                    );
                }
            }
        }
        events.sendToUser(user.id, "unread_sync", Map.of("at", now));
        return Map.of("ok", true);
    }

    @GetMapping("/dm/users")
    public Map<String, Object> searchDmUsers(HttpServletRequest request, @RequestParam(defaultValue = "") String q) {
        UserRecord me = auth.requireSignedIn(request);
        String kw = q.trim().toLowerCase();
        if (kw.isEmpty()) return Map.of("users", List.of());
        List<Map<String, Object>> users = jdbc.query(
                "SELECT id, name, payload->>'avatarUrl' AS avatar_url FROM users WHERE id <> ? AND LOWER(name) LIKE ? ORDER BY name ASC LIMIT 20",
                (rs, rn) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getString("id"));
                    m.put("name", rs.getString("name"));
                    String av = rs.getString("avatar_url");
                    if (av != null) m.put("avatarUrl", av);
                    return m;
                },
                me.id, "%" + kw + "%"
        );
        return Map.of("users", users);
    }

    @GetMapping("/dm/threads")
    public Map<String, Object> listDmThreads(HttpServletRequest request) {
        UserRecord me = auth.requireSignedIn(request);
        List<Map<String, Object>> threads = jdbc.query(
                """
                SELECT DISTINCT ON (dm.thread_key)
                       dm.thread_key, dm.id, dm.sender_id, dm.recipient_id, dm.content, dm.created_at,
                       CASE WHEN dm.sender_id = ? THEN dm.recipient_id ELSE dm.sender_id END AS peer_id,
                       (SELECT COUNT(*)::int FROM direct_messages u
                        WHERE u.thread_key = dm.thread_key AND u.recipient_id = ? AND u.read_at IS NULL) AS unread_count
                FROM direct_messages dm
                WHERE dm.sender_id = ? OR dm.recipient_id = ?
                ORDER BY dm.thread_key, dm.seq DESC
                """,
                (rs, rn) -> {
                    String peerId = rs.getString("peer_id");
                    UserRecord peer = auth.findUserById(peerId);
                    Map<String, Object> peerMap = new LinkedHashMap<>();
                    peerMap.put("id", peerId);
                    peerMap.put("name", peer != null ? peer.name : "未知用户");
                    if (peer != null && peer.avatarUrl != null) peerMap.put("avatarUrl", peer.avatarUrl);

                    Map<String, Object> lastMsg = new LinkedHashMap<>();
                    lastMsg.put("id", rs.getString("id"));
                    lastMsg.put("senderId", rs.getString("sender_id"));
                    lastMsg.put("recipientId", rs.getString("recipient_id"));
                    lastMsg.put("content", rs.getString("content"));
                    lastMsg.put("createdAt", rs.getString("created_at"));

                    Map<String, Object> t = new LinkedHashMap<>();
                    t.put("threadKey", rs.getString("thread_key"));
                    t.put("peer", peerMap);
                    t.put("lastMessage", lastMsg);
                    t.put("unreadCount", rs.getInt("unread_count"));
                    return t;
                },
                me.id, me.id, me.id, me.id
        );
        threads.sort((a, b) -> {
            @SuppressWarnings("unchecked")
            String ta = String.valueOf(((Map<String, Object>) a.get("lastMessage")).get("createdAt"));
            @SuppressWarnings("unchecked")
            String tb = String.valueOf(((Map<String, Object>) b.get("lastMessage")).get("createdAt"));
            return tb.compareTo(ta);
        });
        return Map.of("threads", threads);
    }

    @GetMapping("/dm/threads/{peerId}")
    public Map<String, Object> getDmMessages(HttpServletRequest request, @PathVariable String peerId) {
        UserRecord me = auth.requireSignedIn(request);
        UserRecord peer = auth.findUserById(peerId);
        if (peer == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该用户");

        String key = dmThreadKey(me.id, peer.id);
        jdbc.update(
                "UPDATE direct_messages SET read_at = ? WHERE thread_key = ? AND recipient_id = ? AND read_at IS NULL",
                Instant.now().toString(), key, me.id
        );
        events.sendToUser(me.id, "unread_sync", Map.of("peerId", peer.id));

        List<Map<String, Object>> messages = jdbc.query(
                "SELECT id, sender_id, recipient_id, content, read_at, created_at FROM direct_messages WHERE thread_key = ? ORDER BY seq ASC LIMIT 200",
                (rs, rn) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getString("id"));
                    m.put("senderId", rs.getString("sender_id"));
                    m.put("recipientId", rs.getString("recipient_id"));
                    m.put("content", rs.getString("content"));
                    m.put("readAt", rs.getString("read_at"));
                    m.put("createdAt", rs.getString("created_at"));
                    return m;
                },
                key
        );
        Map<String, Object> peerMap = new LinkedHashMap<>();
        peerMap.put("id", peer.id);
        peerMap.put("name", peer.name);
        if (peer.avatarUrl != null) peerMap.put("avatarUrl", peer.avatarUrl);
        return Map.of("peer", peerMap, "messages", messages);
    }

    @PostMapping("/dm/threads/{peerId}")
    public Map<String, Object> sendDm(HttpServletRequest request, @PathVariable String peerId, @RequestBody Map<String, Object> body) {
        UserRecord me = auth.requireSignedIn(request);
        if (me.id.equals(peerId)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "不能给自己发送私信");
        }
        UserRecord peer = auth.findUserById(peerId);
        if (peer == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该用户");

        String content = body.get("content") == null ? "" : String.valueOf(body.get("content")).trim();
        if (content.isEmpty() || content.length() > 2000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "私信内容需在 1-2000 字之间");
        }

        String id = UUID.randomUUID().toString();
        String key = dmThreadKey(me.id, peer.id);
        String now = Instant.now().toString();
        jdbc.update(
                """
                INSERT INTO direct_messages (id, thread_key, sender_id, recipient_id, content, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                id, key, me.id, peer.id, content, now
        );

        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("id", id);
        msg.put("senderId", me.id);
        msg.put("recipientId", peer.id);
        msg.put("content", content);
        msg.put("createdAt", now);

        Map<String, Object> ssePayload = new LinkedHashMap<>();
        ssePayload.put("senderId", me.id);
        ssePayload.put("senderName", me.name);
        ssePayload.put("recipientId", peer.id);
        ssePayload.put("message", msg);
        events.sendToUser(peer.id, "dm", ssePayload);
        events.sendToUser(me.id, "dm", ssePayload);

        Map<String, Object> peerMap = new LinkedHashMap<>();
        peerMap.put("id", peer.id);
        peerMap.put("name", peer.name);
        if (peer.avatarUrl != null) peerMap.put("avatarUrl", peer.avatarUrl);
        return Map.of("message", msg, "peer", peerMap);
    }

    private static String dmThreadKey(String a, String b) {
        return a.compareTo(b) <= 0 ? (a + "::" + b) : (b + "::" + a);
    }
}
