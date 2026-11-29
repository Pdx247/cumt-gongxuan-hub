package cn.cumt.gongxuan.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.nio.file.Path;
import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

@ConfigurationProperties(prefix = "gongxuan")
public class AppProperties {
    private String dataDir = "./data";
    private String examScheduleFile = "";
    private String authSecret = "";
    private boolean cookieSecure = false;
    private String superAdminEmails = "";
    private boolean allowDirectRegister = true;

    public String getDataDir() { return dataDir; }
    public void setDataDir(String dataDir) { this.dataDir = dataDir; }

    public String getExamScheduleFile() { return examScheduleFile; }
    public void setExamScheduleFile(String examScheduleFile) { this.examScheduleFile = examScheduleFile; }

    public String getAuthSecret() { return authSecret; }
    public void setAuthSecret(String authSecret) { this.authSecret = authSecret; }

    public boolean isCookieSecure() { return cookieSecure; }
    public void setCookieSecure(boolean cookieSecure) { this.cookieSecure = cookieSecure; }

    public String getSuperAdminEmails() { return superAdminEmails; }
    public void setSuperAdminEmails(String superAdminEmails) { this.superAdminEmails = superAdminEmails; }

    public boolean isAllowDirectRegister() { return allowDirectRegister; }
    public void setAllowDirectRegister(boolean allowDirectRegister) { this.allowDirectRegister = allowDirectRegister; }

    public Path bankDir() {
        return Path.of(dataDir).toAbsolutePath().normalize().resolve("question-banks");
    }

    public Path resolvedExamScheduleFile() {
        if (examScheduleFile != null && !examScheduleFile.isBlank()) {
            return Path.of(examScheduleFile).toAbsolutePath().normalize();
        }
        return Path.of(dataDir).toAbsolutePath().normalize().resolve("exam-schedule.json");
    }

    public Set<String> superAdminEmailSet() {
        if (superAdminEmails == null || superAdminEmails.isBlank()) {
            return Set.of();
        }
        return Arrays.stream(superAdminEmails.split("[,;\\s]+"))
                .map(s -> s.trim().toLowerCase())
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toSet());
    }
}
