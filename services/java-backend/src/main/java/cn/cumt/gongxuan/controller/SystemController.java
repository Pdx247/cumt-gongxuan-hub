package cn.cumt.gongxuan.controller;

import cn.cumt.gongxuan.realtime.LiveEventHub;
import cn.cumt.gongxuan.security.SessionAuthService;
import cn.cumt.gongxuan.security.UserRecord;
import cn.cumt.gongxuan.service.BankStoreService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

@RestController
public class SystemController {
    private static final String ANNOUNCEMENT_KEY = "site_banner_announcement_v1";
    private static final ZoneId CN_ZONE = ZoneId.of("Asia/Shanghai");

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final SessionAuthService auth;
    private final BankStoreService banks;
    private final LiveEventHub events;

    public SystemController(JdbcTemplate jdbc, ObjectMapper mapper, SessionAuthService auth, BankStoreService banks, LiveEventHub events) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.auth = auth;
        this.banks = banks;
        this.events = events;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        Integer dbOk = jdbc.queryForObject("SELECT 1", Integer.class);
        return Map.of(
                "ok", dbOk != null && dbOk == 1,
                "engine", "spring-boot-java21",
                "sseClients", events.activeConnectionCount(),
                "bankCount", banks.listBanks().size(),
                "time", Instant.now().toString()
        );
    }

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter events(HttpServletRequest request) {
        UserRecord user = auth.currentUser(request);
        return events.connect(user != null ? user.id : null);
    }

    @GetMapping("/announcement")
    public Map<String, Object> getAnnouncement() {
        List<String> rows = jdbc.query(
                "SELECT value FROM metadata WHERE key = ?",
                (rs, rn) -> rs.getString("value"),
                ANNOUNCEMENT_KEY
        );
        if (rows.isEmpty()) {
            return Map.of("enabled", false, "text", "", "tone", "info", "updatedAt", "");
        }
        try {
            return mapper.readValue(rows.get(0), new TypeReference<>() {});
        } catch (Exception e) {
            return Map.of("enabled", false, "text", "", "tone", "info", "updatedAt", "");
        }
    }

    @PutMapping("/admin/announcement")
    public Map<String, Object> putAnnouncement(HttpServletRequest request, @RequestBody Map<String, Object> body) {
        UserRecord admin = auth.requireAdmin(request);
        boolean enabled = Boolean.TRUE.equals(body.get("enabled"));
        String text = String.valueOf(body.getOrDefault("text", "")).trim();
        if (text.length() > 300) text = text.substring(0, 300);
        String tone = String.valueOf(body.getOrDefault("tone", "info")).trim();
        if (!Set.of("info", "warn", "success", "urgent").contains(tone)) tone = "info";

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("enabled", enabled && !text.isEmpty());
        payload.put("text", text);
        payload.put("tone", tone);
        payload.put("updatedAt", Instant.now().toString());
        payload.put("updatedBy", admin.name);
        try {
            String json = mapper.writeValueAsString(payload);
            jdbc.update(
                    """
                    INSERT INTO metadata (key, value) VALUES (?, ?)
                    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
                    """,
                    ANNOUNCEMENT_KEY, json
            );
        } catch (Exception e) {
            throw new IllegalStateException("Failed to save announcement", e);
        }
        events.broadcast("announcement", payload);
        return payload;
    }

    @GetMapping("/stats")
    public Map<String, Object> stats() {
        long totalUsers = queryLong("SELECT COUNT(*) FROM users");
        long activeUsers = queryLong("SELECT COUNT(DISTINCT user_id) FROM practice_daily_activity");
        LocalDate today = LocalDate.now(CN_ZONE);
        String todayStr = today.toString();
        String sevenDaysAgo = today.minusDays(6).toString();
        long todayActiveUsers = queryLong("SELECT COUNT(DISTINCT user_id) FROM practice_daily_activity WHERE day = ?", todayStr);
        long activeUsers7d = queryLong("SELECT COUNT(DISTINCT user_id) FROM practice_daily_activity WHERE day >= ?", sevenDaysAgo);
        long totalPracticed = queryLong("SELECT COALESCE(SUM(count), 0) FROM practice_daily_activity");
        long todayPracticed = queryLong("SELECT COALESCE(SUM(count), 0) FROM practice_daily_activity WHERE day = ?", todayStr);

        List<Map<String, Object>> bankList = banks.listBanks();
        long totalQuestions = 0;
        for (Map<String, Object> b : bankList) {
            Object qc = b.get("questionCount");
            if (qc instanceof Number n) totalQuestions += n.longValue();
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("totalUsers", totalUsers);
        res.put("activeUsers", activeUsers);
        res.put("activeUsers7d", activeUsers7d);
        res.put("todayActiveUsers", todayActiveUsers);
        res.put("totalPracticed", totalPracticed);
        res.put("todayPracticed", todayPracticed);
        res.put("bankCount", bankList.size());
        res.put("totalBankQuestions", totalQuestions);
        return res;
    }

    @GetMapping("/exams")
    public Map<String, Object> exams(@RequestParam(name = "studentId", defaultValue = "") String studentId) {
        return banks.lookupExams(studentId);
    }

    private long queryLong(String sql, Object... args) {
        Long val = jdbc.queryForObject(sql, Long.class, args);
        return val != null ? val : 0L;
    }
}
