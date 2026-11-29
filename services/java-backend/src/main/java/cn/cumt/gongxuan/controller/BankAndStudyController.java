package cn.cumt.gongxuan.controller;

import cn.cumt.gongxuan.config.ApiException;
import cn.cumt.gongxuan.security.SessionAuthService;
import cn.cumt.gongxuan.security.UserRecord;
import cn.cumt.gongxuan.service.BankStoreService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

@RestController
public class BankAndStudyController {
    private static final ZoneId CN_ZONE = ZoneId.of("Asia/Shanghai");

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final SessionAuthService auth;
    private final BankStoreService banks;

    public BankAndStudyController(JdbcTemplate jdbc, ObjectMapper mapper, SessionAuthService auth, BankStoreService banks) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.auth = auth;
        this.banks = banks;
    }

    @GetMapping("/banks")
    public List<Map<String, Object>> listBanks() {
        return banks.listBanks();
    }

    @GetMapping("/banks/{slug}")
    public Map<String, Object> getBank(@PathVariable String slug) {
        return banks.getBank(slug);
    }

    @PostMapping("/banks/review")
    public Map<String, Object> reviewQuestions(HttpServletRequest request, @RequestBody Map<String, Object> body) {
        auth.requireSignedIn(request);
        Object rawIds = body.get("questionIds");
        if (!(rawIds instanceof List<?> idList) || idList.isEmpty()) {
            return Map.of("items", List.of(), "total", 0, "page", 1);
        }
        Set<String> wanted = new LinkedHashSet<>();
        for (Object id : idList) {
            if (id != null) wanted.add(String.valueOf(id));
        }
        List<Map<String, Object>> matched = new ArrayList<>();
        for (Map<String, Object> summary : banks.listBanks()) {
            String slug = String.valueOf(summary.get("slug"));
            String course = String.valueOf(summary.getOrDefault("course", slug));
            try {
                for (Map<String, Object> q : banks.getBankQuestions(slug)) {
                    String qid = String.valueOf(q.get("id"));
                    if (wanted.contains(qid)) {
                        Map<String, Object> item = new LinkedHashMap<>(q);
                        item.put("courseSlug", slug);
                        item.put("courseName", course);
                        matched.add(item);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return Map.of("items", matched, "total", matched.size(), "page", 1);
    }

    @PostMapping("/banks/{slug}/attempts")
    public Map<String, Object> recordAttempt(HttpServletRequest request, @PathVariable String slug, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        String questionId = String.valueOf(body.getOrDefault("questionId", "")).trim();
        if (questionId.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "缺少题目 ID");
        }
        recordAttemptsInternal(user.id, slug, List.of(questionId));
        return Map.of("ok", true);
    }

    @PostMapping("/banks/{slug}/attempts/batch")
    public Map<String, Object> recordAttemptsBatch(HttpServletRequest request, @PathVariable String slug, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        Object raw = body.get("questionIds");
        if (!(raw instanceof List<?> list) || list.isEmpty()) {
            return Map.of("ok", true, "recorded", 0);
        }
        List<String> ids = new ArrayList<>();
        for (Object item : list) {
            if (item != null && !String.valueOf(item).isBlank()) ids.add(String.valueOf(item).trim());
        }
        int recorded = recordAttemptsInternal(user.id, slug, ids);
        return Map.of("ok", true, "recorded", recorded);
    }

    @GetMapping("/banks/{slug}/my-progress")
    public Map<String, Object> myProgress(HttpServletRequest request, @PathVariable String slug) {
        UserRecord user = auth.requireSignedIn(request);
        List<Map<String, Object>> questions = banks.getBankQuestions(slug);
        Set<String> practiced = new HashSet<>(jdbc.queryForList(
                "SELECT question_id FROM practice_attempts WHERE slug = ? AND user_id = ?",
                String.class, slug, user.id
        ));
        List<String> practicedIds = new ArrayList<>();
        List<String> unpracticedIds = new ArrayList<>();
        for (Map<String, Object> q : questions) {
            String qid = String.valueOf(q.get("id"));
            if (practiced.contains(qid)) practicedIds.add(qid);
            else unpracticedIds.add(qid);
        }
        return Map.of(
                "answered", practicedIds.size(),
                "total", questions.size(),
                "practicedIds", practicedIds,
                "unpracticedIds", unpracticedIds
        );
    }

    @GetMapping("/banks/{slug}/leaderboard")
    public Map<String, Object> leaderboard(
            HttpServletRequest request,
            @PathVariable String slug,
            @RequestParam(defaultValue = "1") int page
    ) {
        UserRecord me = auth.currentUser(request);
        int totalQuestions = Math.max(1, banks.getBankQuestions(slug).size());
        int safePage = Math.max(1, page);
        int pageSize = 10;

        List<Map<String, Object>> allRows = jdbc.query(
                """
                SELECT a.user_id, u.name, COUNT(*)::int AS answered, MAX(g.updated_at) AS last_at
                FROM practice_attempts a
                JOIN users u ON u.id = a.user_id
                LEFT JOIN practice_groups g ON g.slug = a.slug AND g.user_id = a.user_id
                WHERE a.slug = ?
                GROUP BY a.user_id, u.name
                ORDER BY answered DESC, last_at ASC NULLS LAST
                """,
                (rs, rn) -> {
                    int answered = rs.getInt("answered");
                    String uid = rs.getString("user_id");
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("rank", rn + 1);
                    m.put("userId", uid);
                    m.put("name", rs.getString("name"));
                    m.put("answered", answered);
                    m.put("completionRate", Math.min(100, (int) Math.round(answered * 100.0 / totalQuestions)));
                    m.put("isCurrentUser", me != null && me.id.equals(uid));
                    return m;
                },
                slug
        );

        Map<String, Object> myRank = null;
        if (me != null) {
            for (Map<String, Object> r : allRows) {
                if (Boolean.TRUE.equals(r.get("isCurrentUser"))) {
                    myRank = r;
                    break;
                }
            }
        }
        int start = Math.min(allRows.size(), (safePage - 1) * pageSize);
        int end = Math.min(allRows.size(), start + pageSize);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", allRows.subList(start, end));
        out.put("total", allRows.size());
        out.put("page", safePage);
        out.put("questionCount", totalQuestions);
        out.put("myRank", myRank);
        return out;
    }

    @GetMapping("/banks/{slug}/question-meta")
    public Map<String, Object> questionMeta(@PathVariable String slug) {
        banks.validateSlug(slug);
        Map<String, Integer> commentCounts = new LinkedHashMap<>();
        String prefix = "q:" + slug + ":";
        jdbc.query(
                "SELECT thread_key, COUNT(*)::int AS cnt FROM comments WHERE thread_key LIKE ? GROUP BY thread_key",
                rs -> {
                    String tk = rs.getString("thread_key");
                    if (tk.startsWith(prefix)) {
                        commentCounts.put(tk.substring(prefix.length()), rs.getInt("cnt"));
                    }
                },
                prefix + "%"
        );

        Map<String, Integer> favoriteCounts = new LinkedHashMap<>();
        jdbc.query(
                "SELECT question_id, COUNT(*)::int AS cnt FROM question_favorites WHERE slug = ? GROUP BY question_id",
                rs -> {
                    favoriteCounts.put(rs.getString("question_id"), rs.getInt("cnt"));
                },
                slug
        );
        return Map.of("commentCounts", commentCounts, "favoriteCounts", favoriteCounts);
    }

    @PostMapping("/banks/{slug}/questions/{questionId}/favorite")
    public Map<String, Object> toggleFavorite(
            HttpServletRequest request,
            @PathVariable String slug,
            @PathVariable String questionId,
            @RequestBody Map<String, Object> body
    ) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        boolean favorited = Boolean.TRUE.equals(body.get("favorited"));
        if (favorited) {
            jdbc.update(
                    """
                    INSERT INTO question_favorites (slug, question_id, user_id, created_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT (slug, question_id, user_id) DO NOTHING
                    """,
                    slug, questionId, user.id, Instant.now().toString()
            );
        } else {
            jdbc.update(
                    "DELETE FROM question_favorites WHERE slug = ? AND question_id = ? AND user_id = ?",
                    slug, questionId, user.id
            );
        }
        Integer cnt = jdbc.queryForObject(
                "SELECT COUNT(*)::int FROM question_favorites WHERE slug = ? AND question_id = ?",
                Integer.class, slug, questionId
        );
        return Map.of("ok", true, "favorited", favorited, "favoriteCount", cnt != null ? cnt : 0);
    }

    @PostMapping("/banks/{slug}/favorites/sync")
    public Map<String, Object> syncFavorites(
            HttpServletRequest request,
            @PathVariable String slug,
            @RequestBody Map<String, Object> body
    ) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        Object rawIds = body.get("questionIds");
        String now = Instant.now().toString();
        if (rawIds instanceof List<?> list) {
            for (Object id : list) {
                if (id != null && !String.valueOf(id).isBlank()) {
                    jdbc.update(
                            """
                            INSERT INTO question_favorites (slug, question_id, user_id, created_at)
                            VALUES (?, ?, ?, ?)
                            ON CONFLICT (slug, question_id, user_id) DO NOTHING
                            """,
                            slug, String.valueOf(id).trim(), user.id, now
                    );
                }
            }
        }
        List<String> mine = jdbc.queryForList(
                "SELECT question_id FROM question_favorites WHERE slug = ? AND user_id = ?",
                String.class, slug, user.id
        );
        return Map.of("ok", true, "questionIds", mine);
    }

    @GetMapping("/banks/{slug}/memory-deck")
    public Map<String, Object> getMemoryDeck(
            HttpServletRequest request,
            @PathVariable String slug,
            @RequestParam(defaultValue = "all") String scope
    ) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        List<String> rows = jdbc.query(
                "SELECT payload::text FROM memory_decks WHERE user_id = ? AND slug = ? AND scope_key = ?",
                (rs, rn) -> rs.getString(1),
                user.id, slug, scope
        );
        Object deck = null;
        if (!rows.isEmpty() && rows.get(0) != null) {
            try { deck = mapper.readValue(rows.get(0), Object.class); } catch (Exception ignored) {}
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("deck", deck);
        return out;
    }

    @PutMapping("/banks/{slug}/memory-deck")
    public Map<String, Object> saveMemoryDeck(
            HttpServletRequest request,
            @PathVariable String slug,
            @RequestBody Map<String, Object> body
    ) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        String scope = String.valueOf(body.getOrDefault("scope", "all")).trim();
        Object deck = body.get("deck");
        try {
            String json = deck != null ? mapper.writeValueAsString(deck) : null;
            jdbc.update(
                    """
                    INSERT INTO memory_decks (user_id, slug, scope_key, payload, updated_at)
                    VALUES (?, ?, ?, ?::jsonb, ?)
                    ON CONFLICT (user_id, slug, scope_key) DO UPDATE SET
                      payload = EXCLUDED.payload,
                      updated_at = EXCLUDED.updated_at
                    """,
                    user.id, slug, scope, json, Instant.now().toString()
            );
        } catch (Exception e) {
            throw new IllegalStateException("Failed to save memory deck", e);
        }
        return Map.of("ok", true);
    }

    @GetMapping("/banks/{slug}/categories")
    public Map<String, Object> listCategories(HttpServletRequest request, @PathVariable String slug) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        List<Map<String, Object>> cats = jdbc.query(
                """
                SELECT c.id, c.slug, c.owner_id, u.name AS owner_name, c.name, c.color, c.visibility, c.created_at, c.updated_at
                FROM question_categories c
                JOIN users u ON u.id = c.owner_id
                WHERE c.slug = ? AND (c.visibility = 'public' OR c.owner_id = ?)
                ORDER BY c.updated_at DESC
                """,
                (rs, rn) -> {
                    String id = rs.getString("id");
                    String ownerId = rs.getString("owner_id");
                    List<String> qids = jdbc.queryForList(
                            "SELECT question_id FROM question_category_items WHERE category_id = ? ORDER BY added_at ASC",
                            String.class, id
                    );
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", id);
                    m.put("slug", rs.getString("slug"));
                    m.put("ownerId", ownerId);
                    m.put("ownerName", rs.getString("owner_name"));
                    m.put("isOwner", user.id.equals(ownerId));
                    m.put("name", rs.getString("name"));
                    m.put("color", rs.getString("color"));
                    m.put("visibility", rs.getString("visibility"));
                    m.put("questionIds", qids);
                    m.put("questionCount", qids.size());
                    m.put("createdAt", rs.getString("created_at"));
                    m.put("updatedAt", rs.getString("updated_at"));
                    return m;
                },
                slug, user.id
        );
        return Map.of("categories", cats);
    }

    @PostMapping("/banks/{slug}/categories")
    public Map<String, Object> createCategory(HttpServletRequest request, @PathVariable String slug, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        String name = String.valueOf(body.getOrDefault("name", "")).trim();
        if (name.isEmpty() || name.length() > 40) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "分类名称需在 1-40 字之间");
        }
        String color = String.valueOf(body.getOrDefault("color", "blue")).trim();
        String visibility = "public".equals(body.get("visibility")) ? "public" : "private";
        String id = UUID.randomUUID().toString();
        String now = Instant.now().toString();
        jdbc.update(
                """
                INSERT INTO question_categories (id, slug, owner_id, name, color, visibility, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                id, slug, user.id, name, color, visibility, now, now
        );
        Map<String, Object> cat = new LinkedHashMap<>();
        cat.put("id", id);
        cat.put("slug", slug);
        cat.put("ownerId", user.id);
        cat.put("ownerName", user.name);
        cat.put("isOwner", true);
        cat.put("name", name);
        cat.put("color", color);
        cat.put("visibility", visibility);
        cat.put("questionIds", List.of());
        cat.put("questionCount", 0);
        cat.put("createdAt", now);
        cat.put("updatedAt", now);
        return Map.of("category", cat);
    }

    @PatchMapping("/banks/{slug}/categories/{categoryId}")
    public Map<String, Object> updateCategory(
            HttpServletRequest request,
            @PathVariable String slug,
            @PathVariable String categoryId,
            @RequestBody Map<String, Object> body
    ) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        int updated = jdbc.update(
                """
                UPDATE question_categories
                SET name = COALESCE(NULLIF(?, ''), name),
                    color = COALESCE(NULLIF(?, ''), color),
                    visibility = CASE WHEN ? IN ('public','private') THEN ? ELSE visibility END,
                    updated_at = ?
                WHERE id = ? AND slug = ? AND owner_id = ?
                """,
                String.valueOf(body.getOrDefault("name", "")).trim(),
                String.valueOf(body.getOrDefault("color", "")).trim(),
                String.valueOf(body.getOrDefault("visibility", "")).trim(),
                String.valueOf(body.getOrDefault("visibility", "")).trim(),
                Instant.now().toString(),
                categoryId, slug, user.id
        );
        if (updated == 0) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该分类或无权修改");
        return Map.of("ok", true);
    }

    @DeleteMapping("/banks/{slug}/categories/{categoryId}")
    public Map<String, Object> deleteCategory(HttpServletRequest request, @PathVariable String slug, @PathVariable String categoryId) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        int deleted = jdbc.update(
                "DELETE FROM question_categories WHERE id = ? AND slug = ? AND owner_id = ?",
                categoryId, slug, user.id
        );
        if (deleted == 0) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该分类或无权删除");
        return Map.of("ok", true);
    }

    @PutMapping("/banks/{slug}/categories/{categoryId}/questions/{questionId}")
    public Map<String, Object> addCategoryQuestion(
            HttpServletRequest request,
            @PathVariable String slug,
            @PathVariable String categoryId,
            @PathVariable String questionId
    ) {
        UserRecord user = auth.requireSignedIn(request);
        Integer own = jdbc.queryForObject(
                "SELECT COUNT(*) FROM question_categories WHERE id = ? AND slug = ? AND owner_id = ?",
                Integer.class, categoryId, slug, user.id
        );
        if (own == null || own == 0) throw new ApiException(HttpStatus.FORBIDDEN, "无权操作该分类");
        String now = Instant.now().toString();
        jdbc.update(
                """
                INSERT INTO question_category_items (category_id, question_id, added_at)
                VALUES (?, ?, ?)
                ON CONFLICT (category_id, question_id) DO NOTHING
                """,
                categoryId, questionId, now
        );
        jdbc.update("UPDATE question_categories SET updated_at = ? WHERE id = ?", now, categoryId);
        return Map.of("ok", true);
    }

    @DeleteMapping("/banks/{slug}/categories/{categoryId}/questions/{questionId}")
    public Map<String, Object> removeCategoryQuestion(
            HttpServletRequest request,
            @PathVariable String slug,
            @PathVariable String categoryId,
            @PathVariable String questionId
    ) {
        UserRecord user = auth.requireSignedIn(request);
        Integer own = jdbc.queryForObject(
                "SELECT COUNT(*) FROM question_categories WHERE id = ? AND slug = ? AND owner_id = ?",
                Integer.class, categoryId, slug, user.id
        );
        if (own == null || own == 0) throw new ApiException(HttpStatus.FORBIDDEN, "无权操作该分类");
        jdbc.update("DELETE FROM question_category_items WHERE category_id = ? AND question_id = ?", categoryId, questionId);
        return Map.of("ok", true);
    }

    @GetMapping("/banks/{slug}/mock-exams")
    public Map<String, Object> listMockExams(
            HttpServletRequest request,
            @PathVariable String slug,
            @RequestParam(defaultValue = "20") int limit
    ) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        int safeLimit = Math.max(1, Math.min(100, limit));
        List<Map<String, Object>> records = jdbc.query(
                """
                SELECT id, score, correct_count, wrong_count, unanswered_count, total_count, gradable_count, duration_seconds, created_at
                FROM mock_exam_records
                WHERE user_id = ? AND slug = ?
                ORDER BY seq DESC
                LIMIT ?
                """,
                (rs, rn) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getString("id"));
                    m.put("score", rs.getInt("score"));
                    m.put("correctCount", rs.getInt("correct_count"));
                    m.put("wrongCount", rs.getInt("wrong_count"));
                    m.put("unansweredCount", rs.getInt("unanswered_count"));
                    m.put("totalCount", rs.getInt("total_count"));
                    m.put("gradableCount", rs.getInt("gradable_count"));
                    m.put("durationSeconds", rs.getInt("duration_seconds"));
                    m.put("createdAt", rs.getString("created_at"));
                    return m;
                },
                user.id, slug, safeLimit
        );

        int count = records.size();
        Integer bestScore = null, latestScore = null;
        Double avgScore = null;
        int passCount = 0;
        if (count > 0) {
            int sum = 0, max = -1;
            latestScore = (Integer) records.get(0).get("score");
            for (Map<String, Object> r : records) {
                int s = (Integer) r.get("score");
                sum += s;
                if (s > max) max = s;
                if (s >= 60) passCount++;
            }
            bestScore = max;
            avgScore = Math.round(sum * 10.0 / count) / 10.0;
        }
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("count", count);
        stats.put("bestScore", bestScore);
        stats.put("avgScore", avgScore);
        stats.put("latestScore", latestScore);
        stats.put("passCount", passCount);
        return Map.of("records", records, "stats", stats);
    }

    @PostMapping("/banks/{slug}/mock-exams")
    public Map<String, Object> createMockExam(HttpServletRequest request, @PathVariable String slug, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        int score = clampInt(body.get("score"), 0, 100);
        int correct = clampInt(body.get("correctCount"), 0, 10000);
        int wrong = clampInt(body.get("wrongCount"), 0, 10000);
        int unanswered = clampInt(body.get("unansweredCount"), 0, 10000);
        int total = clampInt(body.get("totalCount"), 0, 10000);
        int gradable = clampInt(body.get("gradableCount"), 0, 10000);
        int duration = clampInt(body.get("durationSeconds"), 0, 86400);
        String id = UUID.randomUUID().toString();
        String now = Instant.now().toString();
        jdbc.update(
                """
                INSERT INTO mock_exam_records (id, user_id, slug, score, correct_count, wrong_count, unanswered_count, total_count, gradable_count, duration_seconds, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                id, user.id, slug, score, correct, wrong, unanswered, total, gradable, duration, now
        );
        return Map.of("record", Map.of("id", id, "score", score, "createdAt", now));
    }

    @DeleteMapping("/banks/{slug}/mock-exams/{recordId}")
    public Map<String, Object> deleteMockExam(HttpServletRequest request, @PathVariable String slug, @PathVariable String recordId) {
        UserRecord user = auth.requireSignedIn(request);
        jdbc.update("DELETE FROM mock_exam_records WHERE id = ? AND slug = ? AND user_id = ?", recordId, slug, user.id);
        return Map.of("ok", true);
    }

    @GetMapping("/banks/{slug}/ai-explanations")
    public Map<String, Object> aiExplanations(@PathVariable String slug) {
        banks.validateSlug(slug);
        Map<String, Object> items = new LinkedHashMap<>();
        jdbc.query(
                "SELECT question_id, explanation, model, updated_at FROM question_ai_explanations WHERE slug = ?",
                rs -> {
                    items.put(rs.getString("question_id"), Map.of(
                            "explanation", rs.getString("explanation"),
                            "model", rs.getString("model"),
                            "updatedAt", rs.getString("updated_at")
                    ));
                },
                slug
        );
        return Map.of("items", items);
    }

    private int recordAttemptsInternal(String userId, String slug, List<String> questionIds) {
        String now = Instant.now().toString();
        String today = LocalDate.now(CN_ZONE).toString();
        jdbc.update(
                """
                INSERT INTO practice_groups (slug, user_id, updated_at) VALUES (?, ?, ?)
                ON CONFLICT (slug, user_id) DO UPDATE SET updated_at = EXCLUDED.updated_at
                """,
                slug, userId, now
        );
        int newlyInserted = 0;
        for (String qid : questionIds) {
            int n = jdbc.update(
                    """
                    INSERT INTO practice_attempts (slug, user_id, question_id) VALUES (?, ?, ?)
                    ON CONFLICT (slug, user_id, question_id) DO NOTHING
                    """,
                    slug, userId, qid
            );
            newlyInserted += n;
        }
        int delta = Math.max(questionIds.size(), newlyInserted);
        if (delta > 0) {
            jdbc.update(
                    """
                    INSERT INTO practice_daily_activity (user_id, day, count) VALUES (?, ?, ?)
                    ON CONFLICT (user_id, day) DO UPDATE SET count = practice_daily_activity.count + EXCLUDED.count
                    """,
                    userId, today, delta
            );
        }
        return questionIds.size();
    }

    private static int clampInt(Object raw, int min, int max) {
        if (raw instanceof Number n) return Math.max(min, Math.min(max, n.intValue()));
        try {
            return Math.max(min, Math.min(max, Integer.parseInt(String.valueOf(raw))));
        } catch (Exception e) {
            return min;
        }
    }
}
