package cn.cumt.gongxuan.security;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

public class UserRecord {
    public String id;
    public String email;
    public String name;
    public String passwordSalt;
    public String passwordHash;
    public String createdAt;
    public String avatarUrl;
    public String role;
    public String skin;
    public Map<String, Object> ban;

    public boolean isActiveBan() {
        if (ban == null || ban.isEmpty()) return false;
        Object perm = ban.get("permanent");
        if (Boolean.TRUE.equals(perm)) return true;
        Object untilObj = ban.get("until");
        if (untilObj instanceof String untilStr && !untilStr.isBlank()) {
            try {
                return Instant.parse(untilStr).isAfter(Instant.now());
            } catch (Exception ignored) {
                return false;
            }
        }
        return false;
    }

    public Map<String, Object> toPayloadMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("email", email);
        m.put("name", name);
        if (passwordSalt != null) m.put("passwordSalt", passwordSalt);
        if (passwordHash != null) m.put("passwordHash", passwordHash);
        m.put("createdAt", createdAt);
        if (avatarUrl != null) m.put("avatarUrl", avatarUrl);
        if (role != null) m.put("role", role);
        if (skin != null) m.put("skin", skin);
        if (ban != null) m.put("ban", ban);
        return m;
    }
}
