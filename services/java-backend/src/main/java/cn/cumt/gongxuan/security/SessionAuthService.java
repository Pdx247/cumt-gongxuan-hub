package cn.cumt.gongxuan.security;

import cn.cumt.gongxuan.config.ApiException;
import cn.cumt.gongxuan.config.AppProperties;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

@Service
public class SessionAuthService {
    public static final String SESSION_COOKIE = "zhixuan_session";

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final PasswordService passwords;
    private final AppProperties props;

    public SessionAuthService(JdbcTemplate jdbc, ObjectMapper mapper, PasswordService passwords, AppProperties props) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.passwords = passwords;
        this.props = props;
    }

    public boolean isSuperAdmin(UserRecord user) {
        if (user == null || user.email == null) return false;
        return props.superAdminEmailSet().contains(user.email.trim().toLowerCase());
    }

    public boolean isAdmin(UserRecord user) {
        if (user == null) return false;
        if (isSuperAdmin(user)) return true;
        return "admin".equalsIgnoreCase(user.role) || "super_admin".equalsIgnoreCase(user.role);
    }

    public UserRecord findUserById(String id) {
        if (id == null || id.isBlank()) return null;
        List<UserRecord> list = jdbc.query(
                "SELECT id, email, name, payload::text AS payload_text FROM users WHERE id = ?",
                (rs, rowNum) -> parseUser(rs.getString("id"), rs.getString("email"), rs.getString("name"), rs.getString("payload_text")),
                id
        );
        return list.isEmpty() ? null : list.get(0);
    }

    public UserRecord findUserByEmail(String email) {
        if (email == null || email.isBlank()) return null;
        List<UserRecord> list = jdbc.query(
                "SELECT id, email, name, payload::text AS payload_text FROM users WHERE LOWER(email) = LOWER(?)",
                (rs, rowNum) -> parseUser(rs.getString("id"), rs.getString("email"), rs.getString("name"), rs.getString("payload_text")),
                email.trim()
        );
        return list.isEmpty() ? null : list.get(0);
    }

    public UserRecord createUser(String email, String name, String password) {
        String cleanEmail = email.trim().toLowerCase();
        String cleanName = name.trim();
        if (findUserByEmail(cleanEmail) != null) {
            throw new ApiException(HttpStatus.CONFLICT, "该邮箱已注册");
        }
        UserRecord u = new UserRecord();
        u.id = UUID.randomUUID().toString();
        u.email = cleanEmail;
        u.name = cleanName;
        u.passwordSalt = passwords.randomHex(16);
        u.passwordHash = passwords.hashPassword(password, u.passwordSalt);
        u.createdAt = Instant.now().toString();
        saveUser(u);
        return u;
    }

    public void saveUser(UserRecord u) {
        try {
            String json = mapper.writeValueAsString(u.toPayloadMap());
            jdbc.update(
                    """
                    INSERT INTO users (id, email, name, payload)
                    VALUES (?, ?, ?, ?::jsonb)
                    ON CONFLICT (id) DO UPDATE SET
                      email = EXCLUDED.email,
                      name = EXCLUDED.name,
                      payload = EXCLUDED.payload
                    """,
                    u.id, u.email, u.name, json
            );
        } catch (Exception e) {
            throw new IllegalStateException("Failed to persist user", e);
        }
    }

    public String createSession(HttpServletResponse response, String userId) {
        String token = passwords.randomBase64Url(32);
        String hash = passwords.tokenHash(token);
        long nowMs = System.currentTimeMillis();
        long expiresAtMs = nowMs + Duration.ofDays(30).toMillis();
        Map<String, Object> payload = Map.of(
                "tokenHash", hash,
                "userId", userId,
                "createdAt", Instant.ofEpochMilli(nowMs).toString(),
                "expiresAt", Instant.ofEpochMilli(expiresAtMs).toString()
        );
        try {
            jdbc.update(
                    "INSERT INTO sessions (token_hash, user_id, expires_at, payload) VALUES (?, ?, ?, ?::jsonb)",
                    hash, userId, expiresAtMs, mapper.writeValueAsString(payload)
            );
        } catch (Exception e) {
            throw new IllegalStateException("Failed to create session", e);
        }
        ResponseCookie cookie = ResponseCookie.from(SESSION_COOKIE, token)
                .httpOnly(true)
                .secure(props.isCookieSecure())
                .sameSite("Lax")
                .path("/")
                .maxAge(Duration.ofDays(30))
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return token;
    }

    public void deleteSession(HttpServletRequest request, HttpServletResponse response) {
        String token = extractCookie(request, SESSION_COOKIE);
        if (token != null && !token.isBlank()) {
            jdbc.update("DELETE FROM sessions WHERE token_hash = ?", passwords.tokenHash(token));
        }
        ResponseCookie cookie = ResponseCookie.from(SESSION_COOKIE, "")
                .httpOnly(true)
                .secure(props.isCookieSecure())
                .sameSite("Lax")
                .path("/")
                .maxAge(0)
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    public UserRecord currentUser(HttpServletRequest request) {
        String token = extractCookie(request, SESSION_COOKIE);
        if (token == null || token.isBlank()) return null;
        String hash = passwords.tokenHash(token);
        long nowMs = System.currentTimeMillis();
        List<UserRecord> rows = jdbc.query(
                """
                SELECT u.id, u.email, u.name, u.payload::text AS payload_text
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ? AND s.expires_at > ?
                """,
                (rs, rn) -> parseUser(rs.getString("id"), rs.getString("email"), rs.getString("name"), rs.getString("payload_text")),
                hash, nowMs
        );
        if (rows.isEmpty()) return null;
        UserRecord u = rows.get(0);
        return u.isActiveBan() ? null : u;
    }

    public UserRecord requireSignedIn(HttpServletRequest request) {
        UserRecord u = currentUser(request);
        if (u == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "请先登录后再访问");
        }
        return u;
    }

    public UserRecord requireAdmin(HttpServletRequest request) {
        UserRecord u = requireSignedIn(request);
        if (!isAdmin(u)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "需要管理员权限");
        }
        return u;
    }

    public UserRecord requireSuperAdmin(HttpServletRequest request) {
        UserRecord u = requireSignedIn(request);
        if (!isSuperAdmin(u)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "需要超级管理员权限");
        }
        return u;
    }

    public Map<String, Object> getStudentVerification(String userId) {
        List<Map<String, Object>> rows = jdbc.query(
                "SELECT student_id, cumt_email, verified_at FROM student_verifications WHERE user_id = ?",
                (rs, rn) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("studentId", rs.getString("student_id"));
                    m.put("cumtEmail", rs.getString("cumt_email"));
                    m.put("verifiedAt", rs.getString("verified_at"));
                    return m;
                },
                userId
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public Map<String, Object> publicUser(UserRecord user) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", user.id);
        out.put("email", user.email);
        out.put("name", user.name);
        out.put("createdAt", user.createdAt);
        if (user.avatarUrl != null && !user.avatarUrl.isBlank()) {
            out.put("avatarUrl", user.avatarUrl);
        }
        boolean admin = isAdmin(user);
        if (admin) {
            out.put("isAdmin", true);
            out.put("hangerEligible", true);
            if (user.skin != null && !user.skin.isBlank()) {
                out.put("skin", user.skin);
            }
        }
        if (isSuperAdmin(user)) {
            out.put("isSuperAdmin", true);
        }
        Map<String, Object> sv = getStudentVerification(user.id);
        if (sv != null) {
            out.put("isCumtVerified", true);
            out.put("studentVerification", sv);
        }
        return out;
    }

    private UserRecord parseUser(String id, String email, String name, String payloadText) {
        UserRecord u = new UserRecord();
        u.id = id;
        u.email = email;
        u.name = name;
        try {
            Map<String, Object> p = mapper.readValue(payloadText, new TypeReference<>() {});
            u.passwordSalt = asString(p.get("passwordSalt"));
            u.passwordHash = asString(p.get("passwordHash"));
            u.createdAt = asString(p.get("createdAt"));
            u.avatarUrl = asString(p.get("avatarUrl"));
            u.role = asString(p.get("role"));
            u.skin = asString(p.get("skin"));
            Object banObj = p.get("ban");
            if (banObj instanceof Map<?, ?> bm) {
                Map<String, Object> banMap = new LinkedHashMap<>();
                bm.forEach((k, v) -> banMap.put(String.valueOf(k), v));
                u.ban = banMap;
            }
        } catch (Exception ignored) {
        }
        return u;
    }

    private static String asString(Object o) {
        return o instanceof String s ? s : null;
    }

    private static String extractCookie(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) return null;
        for (Cookie c : cookies) {
            if (name.equals(c.getName())) return c.getValue();
        }
        return null;
    }
}
