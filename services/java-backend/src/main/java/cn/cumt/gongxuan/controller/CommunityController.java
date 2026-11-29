package cn.cumt.gongxuan.controller;

import cn.cumt.gongxuan.config.ApiException;
import cn.cumt.gongxuan.realtime.LiveEventHub;
import cn.cumt.gongxuan.security.SessionAuthService;
import cn.cumt.gongxuan.security.UserRecord;
import cn.cumt.gongxuan.service.BankStoreService;
import cn.cumt.gongxuan.service.NotificationService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.*;

@RestController
public class CommunityController {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final SessionAuthService auth;
    private final BankStoreService banks;
    private final NotificationService notifications;
    private final LiveEventHub events;

    public CommunityController(
            JdbcTemplate jdbc,
            ObjectMapper mapper,
            SessionAuthService auth,
            BankStoreService banks,
            NotificationService notifications,
            LiveEventHub events
    ) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.auth = auth;
        this.banks = banks;
        this.notifications = notifications;
        this.events = events;
    }

    // ---------- Comment Votes ----------

    @PostMapping("/comments/vote")
    public Map<String, Object> voteComment(HttpServletRequest request, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        String targetId = str(body.get("targetId"));
        if (targetId.isEmpty() || targetId.length() > 160) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "无效的投票对象");
        }
        int value = 0;
        if (body.get("value") instanceof Number n) value = n.intValue();
        if (value != -1 && value != 0 && value != 1) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "投票值只能为 -1、0 或 1");
        }
        if (value == 0) {
            jdbc.update("DELETE FROM comment_votes WHERE target_id = ? AND user_id = ?", targetId, user.id);
        } else {
            jdbc.update(
                    """
                    INSERT INTO comment_votes (target_id, user_id, value, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT (target_id, user_id) DO UPDATE SET
                      value = EXCLUDED.value,
                      updated_at = EXCLUDED.updated_at
                    """,
                    targetId, user.id, value, Instant.now().toString()
            );
        }
        Integer score = jdbc.queryForObject(
                "SELECT COALESCE(SUM(value), 0)::int FROM comment_votes WHERE target_id = ?",
                Integer.class, targetId
        );
        int finalScore = score != null ? score : 0;
        events.broadcast("vote", Map.of("targetId", targetId, "score", finalScore));
        return Map.of("targetId", targetId, "score", finalScore, "myVote", value);
    }

    // ---------- Course & Question Comments ----------

    @GetMapping("/banks/{slug}/comments")
    public Map<String, Object> listCourseComments(HttpServletRequest request, @PathVariable String slug) {
        banks.validateSlug(slug);
        UserRecord viewer = auth.currentUser(request);
        List<Map<String, Object>> comments = listThreadComments("course:" + slug, "cmt:", viewer);
        return Map.of("comments", comments);
    }

    @PostMapping("/banks/{slug}/comments")
    public Map<String, Object> postCourseComment(HttpServletRequest request, @PathVariable String slug, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        String content = str(body.get("content"));
        if (content.isEmpty() || content.length() > 2000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "评论内容需在 1-2000 字之间");
        }
        String parentId = str(body.get("parentId"));
        String threadKey = "course:" + slug;
        Map<String, Object> created = insertThreadComment(threadKey, user, content, parentId.isEmpty() ? null : parentId);

        if (!parentId.isEmpty()) {
            String parentAuthor = findCommentAuthor(threadKey, parentId);
            String courseName = banks.getBankCourseName(slug);
            notifications.notifyUser(
                    parentAuthor, user.id, user.name, "course_comment_reply",
                    user.name + " 回复了你在《" + courseName + "》的评论",
                    content, "/banks/" + slug
            );
        }
        events.broadcast("comments", Map.of("scope", "course", "slug", slug));
        return Map.of("comment", created);
    }

    @DeleteMapping("/banks/{slug}/comments/{commentId}")
    public Map<String, Object> deleteCourseComment(HttpServletRequest request, @PathVariable String slug, @PathVariable String commentId) {
        UserRecord user = auth.requireSignedIn(request);
        deleteThreadComment("course:" + slug, commentId, user);
        events.broadcast("comments", Map.of("scope", "course", "slug", slug));
        return Map.of("ok", true);
    }

    @GetMapping("/banks/{slug}/questions/{questionId}/comments")
    public Map<String, Object> listQuestionComments(HttpServletRequest request, @PathVariable String slug, @PathVariable String questionId) {
        banks.validateSlug(slug);
        UserRecord viewer = auth.currentUser(request);
        List<Map<String, Object>> comments = listThreadComments("q:" + slug + ":" + questionId, "cmt:", viewer);
        return Map.of("comments", comments);
    }

    @PostMapping("/banks/{slug}/questions/{questionId}/comments")
    public Map<String, Object> postQuestionComment(
            HttpServletRequest request,
            @PathVariable String slug,
            @PathVariable String questionId,
            @RequestBody Map<String, Object> body
    ) {
        UserRecord user = auth.requireSignedIn(request);
        banks.validateSlug(slug);
        String content = str(body.get("content"));
        if (content.isEmpty() || content.length() > 2000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "评论内容需在 1-2000 字之间");
        }
        String parentId = str(body.get("parentId"));
        String threadKey = "q:" + slug + ":" + questionId;
        Map<String, Object> created = insertThreadComment(threadKey, user, content, parentId.isEmpty() ? null : parentId);

        if (!parentId.isEmpty()) {
            String parentAuthor = findCommentAuthor(threadKey, parentId);
            String courseName = banks.getBankCourseName(slug);
            notifications.notifyUser(
                    parentAuthor, user.id, user.name, "question_comment_reply",
                    user.name + " 回复了你在《" + courseName + "》的题目讨论",
                    content, "/banks/" + slug
            );
        }
        events.broadcast("comments", Map.of("scope", "question", "slug", slug, "questionId", questionId));
        return Map.of("comment", created);
    }

    @DeleteMapping("/banks/{slug}/questions/{questionId}/comments/{commentId}")
    public Map<String, Object> deleteQuestionComment(
            HttpServletRequest request,
            @PathVariable String slug,
            @PathVariable String questionId,
            @PathVariable String commentId
    ) {
        UserRecord user = auth.requireSignedIn(request);
        deleteThreadComment("q:" + slug + ":" + questionId, commentId, user);
        events.broadcast("comments", Map.of("scope", "question", "slug", slug, "questionId", questionId));
        return Map.of("ok", true);
    }

    // ---------- Red / Black Reports ----------

    @GetMapping("/red-black")
    public Map<String, Object> redBlackSummary() {
        Map<String, Map<String, Object>> bankBadges = new LinkedHashMap<>();
        jdbc.query(
                """
                SELECT slug,
                       SUM(CASE WHEN verdict = 'red' THEN 1 ELSE 0 END)::int AS red_cnt,
                       SUM(CASE WHEN verdict = 'black' THEN 1 ELSE 0 END)::int AS black_cnt,
                       ROUND(AVG(hit_rate))::int AS avg_hit
                FROM bank_exam_reports
                GROUP BY slug
                """,
                rs -> {
                    int red = rs.getInt("red_cnt");
                    int black = rs.getInt("black_cnt");
                    String board = red > black ? "red" : (black > red ? "black" : "mixed");
                    Map<String, Object> badge = new LinkedHashMap<>();
                    badge.put("board", board);
                    badge.put("redCount", red);
                    badge.put("blackCount", black);
                    Object avg = rs.getObject("avg_hit");
                    badge.put("avgHitRate", avg != null ? ((Number) avg).intValue() : null);
                    bankBadges.put(rs.getString("slug"), badge);
                }
        );
        return Map.of("bankBadges", bankBadges);
    }

    @GetMapping("/banks/{slug}/red-black")
    public Map<String, Object> bankRedBlack(HttpServletRequest request, @PathVariable String slug) {
        banks.validateSlug(slug);
        UserRecord viewer = auth.currentUser(request);
        List<Map<String, Object>> reports = jdbc.query(
                """
                SELECT id, slug, user_id, user_name, verdict, hit_rate, semester, note, created_at, updated_at
                FROM bank_exam_reports WHERE slug = ? ORDER BY updated_at DESC
                """,
                (rs, rn) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getString("id"));
                    m.put("slug", rs.getString("slug"));
                    m.put("userId", rs.getString("user_id"));
                    m.put("userName", rs.getString("user_name"));
                    m.put("verdict", rs.getString("verdict"));
                    Object hr = rs.getObject("hit_rate");
                    m.put("hitRate", hr != null ? ((Number) hr).intValue() : null);
                    m.put("semester", rs.getString("semester"));
                    m.put("note", rs.getString("note"));
                    m.put("createdAt", rs.getString("created_at"));
                    m.put("updatedAt", rs.getString("updated_at"));
                    return m;
                },
                slug
        );
        int red = 0, black = 0;
        Map<String, Object> myReport = null;
        for (Map<String, Object> r : reports) {
            if ("red".equals(r.get("verdict"))) red++;
            else black++;
            if (viewer != null && viewer.id.equals(r.get("userId"))) myReport = r;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("slug", slug);
        out.put("redCount", red);
        out.put("blackCount", black);
        out.put("board", red == 0 && black == 0 ? null : (red > black ? "red" : (black > red ? "black" : "mixed")));
        out.put("reports", reports);
        out.put("myReport", myReport);
        return out;
    }

    @PostMapping("/red-black/reports")
    public Map<String, Object> upsertRedBlackReport(HttpServletRequest request, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        String slug = str(body.get("slug"));
        banks.validateSlug(slug);
        String verdict = str(body.get("verdict"));
        if (!"red".equals(verdict) && !"black".equals(verdict)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "评价类型只能是 red 或 black");
        }
        Integer hitRate = null;
        if (body.get("hitRate") instanceof Number n) {
            hitRate = Math.max(0, Math.min(100, n.intValue()));
        }
        String semester = str(body.get("semester"));
        String note = str(body.get("note"));
        if (note.length() > 500) note = note.substring(0, 500);
        String id = UUID.randomUUID().toString();
        String now = Instant.now().toString();
        jdbc.update(
                """
                INSERT INTO bank_exam_reports (id, slug, user_id, user_name, verdict, hit_rate, semester, note, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (slug, user_id) DO UPDATE SET
                  user_name = EXCLUDED.user_name,
                  verdict = EXCLUDED.verdict,
                  hit_rate = EXCLUDED.hit_rate,
                  semester = EXCLUDED.semester,
                  note = EXCLUDED.note,
                  updated_at = EXCLUDED.updated_at
                """,
                id, slug, user.id, user.name, verdict, hitRate, semester, note, now, now
        );
        events.broadcast("red_black", Map.of("slug", slug));
        return Map.of("ok", true);
    }

    @DeleteMapping("/red-black/reports/{slug}")
    public Map<String, Object> deleteMyRedBlackReport(HttpServletRequest request, @PathVariable String slug) {
        UserRecord user = auth.requireSignedIn(request);
        jdbc.update("DELETE FROM bank_exam_reports WHERE slug = ? AND user_id = ?", slug, user.id);
        events.broadcast("red_black", Map.of("slug", slug));
        return Map.of("ok", true);
    }

    // ---------- Issues ----------

    @GetMapping("/issues")
    public Map<String, Object> listIssues(
            HttpServletRequest request,
            @RequestParam(defaultValue = "open") String status,
            @RequestParam(defaultValue = "all") String label,
            @RequestParam(defaultValue = "") String bankSlug,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "1") int page
    ) {
        UserRecord viewer = auth.currentUser(request);
        int safePage = Math.max(1, page);
        int pageSize = 15;
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> params = new ArrayList<>();
        if ("open".equals(status) || "closed".equals(status)) {
            where.append(" AND i.status = ?");
            params.add(status);
        }
        if (!"all".equals(label) && !label.isBlank()) {
            where.append(" AND i.label = ?");
            params.add(label.trim());
        }
        if ("__general__".equals(bankSlug)) {
            where.append(" AND i.bank_slug = ''");
        } else if (!bankSlug.isBlank()) {
            where.append(" AND i.bank_slug = ?");
            params.add(bankSlug.trim());
        }
        if (!q.isBlank()) {
            where.append(" AND (LOWER(i.title) LIKE ? OR LOWER(i.bank_course) LIKE ? OR CAST(i.num AS TEXT) = ?)");
            String like = "%" + q.trim().toLowerCase() + "%";
            params.add(like);
            params.add(like);
            params.add(q.trim().replaceFirst("^#", ""));
        }

        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM issues i" + where, Integer.class, params.toArray());
        Integer openCount = jdbc.queryForObject("SELECT COUNT(*) FROM issues WHERE status = 'open'", Integer.class);
        Integer closedCount = jdbc.queryForObject("SELECT COUNT(*) FROM issues WHERE status = 'closed'", Integer.class);

        List<Object> queryParams = new ArrayList<>(params);
        queryParams.add(pageSize);
        queryParams.add((safePage - 1) * pageSize);

        List<Map<String, Object>> items = jdbc.query(
                """
                SELECT i.*,
                       (SELECT COUNT(*)::int FROM issue_upvotes u WHERE u.issue_id = i.id) AS upvote_count,
                       (SELECT COUNT(*)::int FROM issue_comments c WHERE c.issue_id = i.id) AS comment_count
                FROM issues i
                """ + where + " ORDER BY i.pinned DESC, i.num DESC LIMIT ? OFFSET ?",
                (rs, rn) -> {
                    String issueId = rs.getString("id");
                    boolean upvoted = viewer != null && Boolean.TRUE.equals(jdbc.queryForObject(
                            "SELECT EXISTS(SELECT 1 FROM issue_upvotes WHERE issue_id = ? AND user_id = ?)",
                            Boolean.class, issueId, viewer.id
                    ));
                    return mapIssueRow(rs, upvoted);
                },
                queryParams.toArray()
        );

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("total", total != null ? total : 0);
        out.put("openCount", openCount != null ? openCount : 0);
        out.put("closedCount", closedCount != null ? closedCount : 0);
        out.put("page", safePage);
        out.put("pageSize", pageSize);
        return out;
    }

    @GetMapping("/issues/{issueId}")
    public Map<String, Object> getIssueDetail(HttpServletRequest request, @PathVariable String issueId) {
        UserRecord viewer = auth.currentUser(request);
        Map<String, Object> issue = findIssueByIdOrNum(issueId, viewer);
        if (issue == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该 Issue");

        String realId = String.valueOf(issue.get("id"));
        List<Map<String, Object>> comments = jdbc.query(
                "SELECT id, parent_id, author_id, author_name, content, created_at FROM issue_comments WHERE issue_id = ? ORDER BY seq ASC",
                (rs, rn) -> {
                    String cid = rs.getString("id");
                    String target = "icmt:" + cid;
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", cid);
                    m.put("parentId", rs.getString("parent_id"));
                    m.put("author", Map.of("id", rs.getString("author_id"), "name", rs.getString("author_name")));
                    m.put("content", rs.getString("content"));
                    m.put("createdAt", rs.getString("created_at"));
                    m.put("score", voteScore(target));
                    m.put("myVote", viewer != null ? myVote(target, viewer.id) : 0);
                    return m;
                },
                realId
        );
        return Map.of("issue", issue, "comments", comments);
    }

    @PostMapping("/issues")
    public Map<String, Object> createIssue(HttpServletRequest request, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        String title = str(body.get("title"));
        if (title.length() < 2 || title.length() > 140) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Issue 标题需在 2-140 字之间");
        }
        String content = str(body.get("body"));
        String label = str(body.get("label"));
        if (!Set.of("errata", "wrong_answer", "missing", "feature", "bug", "other").contains(label)) {
            label = "other";
        }
        String bankSlug = str(body.get("bankSlug"));
        String bankCourse = bankSlug.isEmpty() ? "" : banks.getBankCourseName(bankSlug);
        String id = UUID.randomUUID().toString();
        String now = Instant.now().toString();

        Long num = jdbc.queryForObject(
                """
                INSERT INTO issues (id, title, body, label, status, pinned, bank_slug, bank_course, author_id, author_name, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'open', 0, ?, ?, ?, ?, ?, ?)
                RETURNING num
                """,
                Long.class,
                id, title, content, label, bankSlug, bankCourse, user.id, user.name, now, now
        );
        events.broadcast("issues", Map.of("issueId", id, "issueNum", num));
        Map<String, Object> created = findIssueByIdOrNum(id, user);
        return Map.of("issue", created);
    }

    @PatchMapping("/issues/{issueId}")
    public Map<String, Object> patchIssue(HttpServletRequest request, @PathVariable String issueId, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        Map<String, Object> existing = findIssueByIdOrNum(issueId, user);
        if (existing == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该 Issue");

        String realId = String.valueOf(existing.get("id"));
        @SuppressWarnings("unchecked")
        Map<String, Object> author = (Map<String, Object>) existing.get("author");
        boolean isOwner = user.id.equals(author.get("id"));
        boolean isAdmin = auth.isAdmin(user);
        if (!isOwner && !isAdmin) throw new ApiException(HttpStatus.FORBIDDEN, "无权操作该 Issue");

        String now = Instant.now().toString();
        if (body.containsKey("status")) {
            String nextStatus = str(body.get("status"));
            if ("closed".equals(nextStatus)) {
                jdbc.update(
                        "UPDATE issues SET status = 'closed', closed_at = ?, closed_by_id = ?, closed_by_name = ?, updated_at = ? WHERE id = ?",
                        now, user.id, user.name, now, realId
                );
            } else if ("open".equals(nextStatus)) {
                jdbc.update(
                        "UPDATE issues SET status = 'open', closed_at = NULL, closed_by_id = NULL, closed_by_name = NULL, updated_at = ? WHERE id = ?",
                        now, realId
                );
            }
        }
        if (body.containsKey("pinned") && isAdmin) {
            jdbc.update("UPDATE issues SET pinned = ?, updated_at = ? WHERE id = ?", Boolean.TRUE.equals(body.get("pinned")) ? 1 : 0, now, realId);
        }
        events.broadcast("issues", Map.of("issueId", realId));
        return getIssueDetail(request, realId);
    }

    @DeleteMapping("/issues/{issueId}")
    public Map<String, Object> deleteIssue(HttpServletRequest request, @PathVariable String issueId) {
        UserRecord user = auth.requireSignedIn(request);
        Map<String, Object> existing = findIssueByIdOrNum(issueId, user);
        if (existing == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该 Issue");
        String realId = String.valueOf(existing.get("id"));
        @SuppressWarnings("unchecked")
        Map<String, Object> author = (Map<String, Object>) existing.get("author");
        if (!user.id.equals(author.get("id")) && !auth.isAdmin(user)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "无权删除该 Issue");
        }
        jdbc.update("DELETE FROM issues WHERE id = ?", realId);
        events.broadcast("issues", Map.of("issueId", realId));
        return Map.of("ok", true);
    }

    @PostMapping("/issues/{issueId}/comments")
    public Map<String, Object> postIssueComment(HttpServletRequest request, @PathVariable String issueId, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        Map<String, Object> existing = findIssueByIdOrNum(issueId, user);
        if (existing == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该 Issue");
        String realId = String.valueOf(existing.get("id"));
        long num = ((Number) existing.get("num")).longValue();
        String content = str(body.get("content"));
        if (content.isEmpty() || content.length() > 2000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "回复内容需在 1-2000 字之间");
        }
        String parentId = str(body.get("parentId"));
        String cid = UUID.randomUUID().toString();
        String now = Instant.now().toString();
        jdbc.update(
                """
                INSERT INTO issue_comments (id, issue_id, parent_id, author_id, author_name, content, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                cid, realId, parentId.isEmpty() ? null : parentId, user.id, user.name, content, now
        );
        jdbc.update("UPDATE issues SET updated_at = ? WHERE id = ?", now, realId);

        @SuppressWarnings("unchecked")
        Map<String, Object> issueAuthor = (Map<String, Object>) existing.get("author");
        String issueAuthorId = String.valueOf(issueAuthor.get("id"));
        String issueTitle = String.valueOf(existing.get("title"));
        String link = "/issues/" + num;

        if (!parentId.isEmpty()) {
            List<String> pa = jdbc.queryForList("SELECT author_id FROM issue_comments WHERE id = ?", String.class, parentId);
            if (!pa.isEmpty()) {
                notifications.notifyUser(pa.get(0), user.id, user.name, "issue_comment_reply",
                        user.name + " 回复了你在 Issue #" + num + " 的评论", content, link);
            }
        }
        notifications.notifyUser(issueAuthorId, user.id, user.name, "issue_reply",
                user.name + " 回复了你的 Issue #" + num + "：" + issueTitle, content, link);

        events.broadcast("issues", Map.of("issueId", realId, "issueNum", num));
        Map<String, Object> comment = new LinkedHashMap<>();
        comment.put("id", cid);
        comment.put("parentId", parentId.isEmpty() ? null : parentId);
        comment.put("author", Map.of("id", user.id, "name", user.name));
        comment.put("content", content);
        comment.put("createdAt", now);
        comment.put("score", 0);
        comment.put("myVote", 0);
        return Map.of("comment", comment);
    }

    @DeleteMapping("/issues/{issueId}/comments/{commentId}")
    public Map<String, Object> deleteIssueComment(HttpServletRequest request, @PathVariable String issueId, @PathVariable String commentId) {
        UserRecord user = auth.requireSignedIn(request);
        List<String> owners = jdbc.queryForList("SELECT author_id FROM issue_comments WHERE id = ?", String.class, commentId);
        if (owners.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "评论不存在");
        if (!user.id.equals(owners.get(0)) && !auth.isAdmin(user)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "无权删除该评论");
        }
        jdbc.update("DELETE FROM issue_comments WHERE id = ?", commentId);
        events.broadcast("issues", Map.of("issueId", issueId));
        return Map.of("ok", true);
    }

    @PostMapping("/issues/{issueId}/upvote")
    public Map<String, Object> toggleIssueUpvote(HttpServletRequest request, @PathVariable String issueId) {
        UserRecord user = auth.requireSignedIn(request);
        Map<String, Object> existing = findIssueByIdOrNum(issueId, user);
        if (existing == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该 Issue");
        String realId = String.valueOf(existing.get("id"));

        Boolean exists = jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM issue_upvotes WHERE issue_id = ? AND user_id = ?)",
                Boolean.class, realId, user.id
        );
        boolean upvoted;
        if (Boolean.TRUE.equals(exists)) {
            jdbc.update("DELETE FROM issue_upvotes WHERE issue_id = ? AND user_id = ?", realId, user.id);
            upvoted = false;
        } else {
            jdbc.update(
                    "INSERT INTO issue_upvotes (issue_id, user_id, created_at) VALUES (?, ?, ?)",
                    realId, user.id, Instant.now().toString()
            );
            upvoted = true;
        }
        Integer cnt = jdbc.queryForObject("SELECT COUNT(*)::int FROM issue_upvotes WHERE issue_id = ?", Integer.class, realId);
        events.broadcast("issues", Map.of("issueId", realId));
        return Map.of("upvoted", upvoted, "upvoteCount", cnt != null ? cnt : 0);
    }

    // ---------- Feedback ----------

    @GetMapping("/feedback")
    public Map<String, Object> listFeedback() {
        List<Map<String, Object>> items = jdbc.query(
                "SELECT payload::text FROM feedback ORDER BY seq DESC LIMIT 100",
                (rs, rn) -> parseJsonMap(rs.getString(1))
        );
        return Map.of("items", items);
    }

    @PostMapping("/feedback")
    public Map<String, Object> postFeedback(HttpServletRequest request, @RequestBody Map<String, Object> body) {
        UserRecord user = auth.requireSignedIn(request);
        String content = str(body.get("content"));
        if (content.isEmpty() || content.length() > 1000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "反馈内容需在 1-1000 字之间");
        }
        String id = UUID.randomUUID().toString();
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", id);
        item.put("authorId", user.id);
        item.put("authorName", user.name);
        item.put("content", content);
        item.put("createdAt", Instant.now().toString());
        try {
            jdbc.update("INSERT INTO feedback (id, payload) VALUES (?, ?::jsonb)", id, mapper.writeValueAsString(item));
        } catch (Exception e) {
            throw new IllegalStateException("Failed to save feedback", e);
        }
        return Map.of("item", item);
    }

    // ---------- Helpers ----------

    private List<Map<String, Object>> listThreadComments(String threadKey, String votePrefix, UserRecord viewer) {
        return jdbc.query(
                "SELECT id, author_id, payload::text FROM comments WHERE thread_key = ? ORDER BY seq ASC",
                (rs, rn) -> {
                    Map<String, Object> p = parseJsonMap(rs.getString("payload"));
                    String cid = rs.getString("id");
                    String target = votePrefix + cid;
                    p.put("id", cid);
                    p.put("score", voteScore(target));
                    p.put("myVote", viewer != null ? myVote(target, viewer.id) : 0);
                    return p;
                },
                threadKey
        );
    }

    private Map<String, Object> insertThreadComment(String threadKey, UserRecord user, String content, String parentId) {
        String id = UUID.randomUUID().toString();
        String now = Instant.now().toString();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("id", id);
        payload.put("parentId", parentId);
        payload.put("authorId", user.id);
        payload.put("authorName", user.name);
        payload.put("content", content);
        payload.put("createdAt", now);
        try {
            jdbc.update(
                    "INSERT INTO comments (thread_key, id, author_id, payload) VALUES (?, ?, ?, ?::jsonb)",
                    threadKey, id, user.id, mapper.writeValueAsString(payload)
            );
        } catch (Exception e) {
            throw new IllegalStateException("Failed to save comment", e);
        }
        payload.put("score", 0);
        payload.put("myVote", 0);
        return payload;
    }

    private void deleteThreadComment(String threadKey, String commentId, UserRecord user) {
        List<String> owners = jdbc.queryForList(
                "SELECT author_id FROM comments WHERE thread_key = ? AND id = ?",
                String.class, threadKey, commentId
        );
        if (owners.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "评论不存在");
        if (!user.id.equals(owners.get(0)) && !auth.isAdmin(user)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "无权删除该评论");
        }
        jdbc.update("DELETE FROM comments WHERE thread_key = ? AND id = ?", threadKey, commentId);
    }

    private String findCommentAuthor(String threadKey, String commentId) {
        List<String> list = jdbc.queryForList(
                "SELECT author_id FROM comments WHERE thread_key = ? AND id = ?",
                String.class, threadKey, commentId
        );
        return list.isEmpty() ? null : list.get(0);
    }

    private Map<String, Object> findIssueByIdOrNum(String issueId, UserRecord viewer) {
        boolean isNum = issueId != null && issueId.matches("^\\d+$");
        String sql = """
                SELECT i.*,
                       (SELECT COUNT(*)::int FROM issue_upvotes u WHERE u.issue_id = i.id) AS upvote_count,
                       (SELECT COUNT(*)::int FROM issue_comments c WHERE c.issue_id = i.id) AS comment_count
                FROM issues i
                """ + (isNum ? "WHERE i.num = ?" : "WHERE i.id = ?");
        Object arg = isNum ? Long.parseLong(issueId) : issueId;
        List<Map<String, Object>> rows = jdbc.query(sql, (rs, rn) -> {
            String realId = rs.getString("id");
            boolean upvoted = viewer != null && Boolean.TRUE.equals(jdbc.queryForObject(
                    "SELECT EXISTS(SELECT 1 FROM issue_upvotes WHERE issue_id = ? AND user_id = ?)",
                    Boolean.class, realId, viewer.id
            ));
            return mapIssueRow(rs, upvoted);
        }, arg);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private Map<String, Object> mapIssueRow(java.sql.ResultSet rs, boolean upvoted) throws java.sql.SQLException {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("num", rs.getLong("num"));
        m.put("id", rs.getString("id"));
        m.put("title", rs.getString("title"));
        String body = rs.getString("body");
        m.put("body", body);
        m.put("bodyPreview", body.length() > 140 ? body.substring(0, 140) : body);
        m.put("label", rs.getString("label"));
        m.put("status", rs.getString("status"));
        m.put("pinned", rs.getInt("pinned") != 0);
        m.put("bankSlug", rs.getString("bank_slug"));
        m.put("bankCourse", rs.getString("bank_course"));
        m.put("author", Map.of("id", rs.getString("author_id"), "name", rs.getString("author_name")));
        m.put("createdAt", rs.getString("created_at"));
        m.put("updatedAt", rs.getString("updated_at"));
        m.put("closedAt", rs.getString("closed_at"));
        if (rs.getString("closed_by_id") != null) {
            m.put("closedBy", Map.of("id", rs.getString("closed_by_id"), "name", rs.getString("closed_by_name")));
        }
        m.put("upvoteCount", rs.getInt("upvote_count"));
        m.put("commentCount", rs.getInt("comment_count"));
        m.put("upvoted", upvoted);
        return m;
    }

    private int voteScore(String targetId) {
        Integer v = jdbc.queryForObject("SELECT COALESCE(SUM(value), 0)::int FROM comment_votes WHERE target_id = ?", Integer.class, targetId);
        return v != null ? v : 0;
    }

    private int myVote(String targetId, String userId) {
        List<Integer> list = jdbc.queryForList("SELECT value::int FROM comment_votes WHERE target_id = ? AND user_id = ?", Integer.class, targetId, userId);
        return list.isEmpty() ? 0 : list.get(0);
    }

    private Map<String, Object> parseJsonMap(String json) {
        try {
            return mapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }
}
