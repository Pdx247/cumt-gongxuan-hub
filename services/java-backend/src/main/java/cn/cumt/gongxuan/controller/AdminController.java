package cn.cumt.gongxuan.controller;

import cn.cumt.gongxuan.config.ApiException;
import cn.cumt.gongxuan.security.SessionAuthService;
import cn.cumt.gongxuan.security.UserRecord;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.*;

@RestController
public class AdminController {
    private final JdbcTemplate jdbc;
    private final SessionAuthService auth;

    public AdminController(JdbcTemplate jdbc, SessionAuthService auth) {
        this.jdbc = jdbc;
        this.auth = auth;
    }

    @GetMapping("/admin/users")
    public Map<String, Object> listUsers(HttpServletRequest request) {
        auth.requireSuperAdmin(request);
        List<String> ids = jdbc.queryForList("SELECT id FROM users ORDER BY id ASC", String.class);
        List<Map<String, Object>> items = new ArrayList<>();
        for (String id : ids) {
            UserRecord u = auth.findUserById(id);
            if (u == null) continue;
            Map<String, Object> m = auth.publicUser(u);
            m.put("isBanned", u.isActiveBan());
            if (u.ban != null) m.put("ban", u.ban);
            items.add(m);
        }
        return Map.of("users", items, "total", items.size());
    }

    @PatchMapping("/admin/users/{userId}/role")
    public Map<String, Object> updateUserRole(
            HttpServletRequest request,
            @PathVariable String userId,
            @RequestBody Map<String, Object> body
    ) {
        auth.requireSuperAdmin(request);
        UserRecord target = auth.findUserById(userId);
        if (target == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该用户");
        if (auth.isSuperAdmin(target)) throw new ApiException(HttpStatus.FORBIDDEN, "不能修改超级管理员角色");
        String role = String.valueOf(body.getOrDefault("role", "user")).trim();
        target.role = "admin".equalsIgnoreCase(role) ? "admin" : "user";
        auth.saveUser(target);
        return Map.of("user", auth.publicUser(target));
    }

    @PostMapping("/admin/users/{userId}/ban")
    public Map<String, Object> banUser(
            HttpServletRequest request,
            @PathVariable String userId,
            @RequestBody Map<String, Object> body
    ) {
        UserRecord actor = auth.requireSuperAdmin(request);
        UserRecord target = auth.findUserById(userId);
        if (target == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该用户");
        if (auth.isSuperAdmin(target)) throw new ApiException(HttpStatus.FORBIDDEN, "不能封禁超级管理员");

        boolean permanent = Boolean.TRUE.equals(body.get("permanent"));
        String reason = String.valueOf(body.getOrDefault("reason", "")).trim();
        String until = permanent ? null : String.valueOf(body.getOrDefault("until", "")).trim();
        Map<String, Object> ban = new LinkedHashMap<>();
        ban.put("permanent", permanent);
        ban.put("until", until != null && !until.isBlank() ? until : null);
        ban.put("reason", reason);
        ban.put("bannedAt", Instant.now().toString());
        ban.put("bannedBy", actor.name);
        target.ban = ban;
        auth.saveUser(target);
        jdbc.update("DELETE FROM sessions WHERE user_id = ?", target.id);
        return Map.of("ok", true, "ban", ban);
    }

    @DeleteMapping("/admin/users/{userId}/ban")
    public Map<String, Object> unbanUser(HttpServletRequest request, @PathVariable String userId) {
        auth.requireSuperAdmin(request);
        UserRecord target = auth.findUserById(userId);
        if (target == null) throw new ApiException(HttpStatus.NOT_FOUND, "未找到该用户");
        target.ban = null;
        auth.saveUser(target);
        return Map.of("ok", true);
    }
}
